"""Qwen3 CPU adapter for llama.cpp b12638 on Linux x64 and Darwin arm64.

One model handle, a private KV context per prompt. The server checks the
GGUF identity, serializes native calls and controls every decode. The
Linux release tarball digest (install.py) or local Darwin library digest
pins the by-value C struct ABI. Linux mounts /kit read-only at runtime.
"""
import codecs
import ctypes as c
import hashlib
import json
import os
from pathlib import Path
import platform
import weakref

LIB_SHA = "28f4c6c888349b7f07dbf62cc970010abd7d78cad28a7e88ee6808f5c35e35b3"
KIT = Path("/kit")
CONTEXT = 512
_ANSWER_PREFIX = ("<|im_start|>assistant\n<think>\n"
                  "The user wants a direct answer.\n</think>\n\n")
_I, _P = c.c_int32, c.c_void_p
_T = c.POINTER(_I)


class _ModelParams(c.Structure):
    _fields_ = [("devices", _P), ("overrides", _P), ("gpu_layers", _I),
                ("other", _I * 13), ("flags", c.c_uint8 * 8)]


class _ContextParams(c.Structure):
    _fields_ = [("sizes", _I * 7), ("threads", _I), ("batch_threads", _I),
                ("other", _I * 27), ("flags", c.c_uint8 * 8), ("tail", _P * 3)]


class _Batch(c.Structure):
    _fields_ = [("count", _I), ("token", _T), ("rest", _P * 5)]


def _load():
    if [c.sizeof(t) for t in (_ModelParams, _ContextParams, _Batch)] != [80, 176, 56]:
        raise RuntimeError("Wrong native ABI")
    host = platform.system(), platform.machine()
    if host == ("Linux", "x86_64"):
        # The Ubuntu release ships dynamically selected CPU variants. Load
        # only from the pinned kit, never the current working directory.
        directory = KIT / "lib"
        ggml = c.CDLL(str(directory / "libggml.so"))
        ggml.ggml_backend_load_all_from_path.argtypes = [c.c_char_p]
        ggml.ggml_backend_load_all_from_path.restype = None
        ggml.ggml_backend_load_all_from_path(os.fsencode(directory))
        ggml.ggml_backend_reg_by_name.argtypes = [c.c_char_p]
        ggml.ggml_backend_reg_by_name.restype = _P
        if not ggml.ggml_backend_reg_by_name(b"CPU"):
            raise RuntimeError("The llama.cpp CPU backend did not load")
        path = directory / "libllama.so"
    elif host == ("Darwin", "arm64"):
        path = Path(os.getenv("LIBLLAMA", Path.home() / ".local/opt/llama.cpp/libllama.dylib"))
        if hashlib.sha256(path.read_bytes()).hexdigest() != LIB_SHA:
            raise RuntimeError("This binding requires the tested Darwin arm64 llama.cpp build 12638")
    else:
        raise RuntimeError("Unsupported llama.cpp platform")
    lib = c.CDLL(str(path))

    def bind(name, result, *args):
        fn = getattr(lib, "llama_" + name)
        fn.restype, fn.argtypes = result, args
        setattr(lib, name, fn)

    bind("backend_init", None)
    bind("model_default_params", _ModelParams)
    bind("context_default_params", _ContextParams)
    bind("model_load_from_file", _P, c.c_char_p, _ModelParams)
    bind("model_get_vocab", _P, _P)
    bind("model_free", None, _P)
    bind("init_from_model", _P, _P, _ContextParams)
    bind("free", None, _P)
    bind("tokenize", _I, _P, c.c_char_p, _I, _T, _I, c.c_bool, c.c_bool)
    bind("batch_get_one", _Batch, _T, _I)
    bind("decode", _I, _P, _Batch)
    bind("sampler_init_greedy", _P)
    bind("sampler_free", None, _P)
    bind("sampler_sample", _I, _P, _P, _I)
    bind("vocab_is_eog", c.c_bool, _P, _I)
    bind("vocab_is_control", c.c_bool, _P, _I)
    bind("vocab_n_tokens", _I, _P)
    bind("token_to_piece", _I, _P, _I, _P, _I, _I, c.c_bool)
    lib.backend_init()
    return lib


def default_path():
    if platform.system() == "Linux":
        return KIT / "model.gguf"
    root = Path(os.getenv("OLLAMA_MODELS", Path.home() / ".ollama/models"))
    manifest = root / "manifests/registry.ollama.ai/library/qwen3/4b"
    layers = json.loads(manifest.read_text())["layers"]
    layer = next(x for x in layers if x["mediaType"] == "application/vnd.ollama.image.model")
    return root / "blobs" / layer["digest"].replace(":", "-")


class LocalModel:
    def __init__(self, path=None):
        self.path = Path(path) if path else default_path()
        self.lib = lib = _load()
        p = lib.model_default_params()
        self.devices = (_P * 1)(None)
        p.devices, p.gpu_layers = c.addressof(self.devices), 0
        p.flags[2] = 0  # avoid weight repacking
        self.handle = lib.model_load_from_file(os.fsencode(self.path), p)
        if not self.handle:
            raise RuntimeError("Could not load GGUF")
        self._release = weakref.finalize(self, lib.model_free, self.handle)
        self.vocab = lib.model_get_vocab(self.handle)
        self.n_vocab = lib.vocab_n_tokens(self.vocab)
        self._sessions = weakref.WeakSet()
        # These two markers are vocabulary tokens, not llama control tokens.
        opening, closing = (self._ids(s, True) for s in ("<think>", "</think>"))
        if len(opening) != 1 or len(closing) != 1:
            self.close()
            raise ValueError("Expected Qwen3 Thinking tokenizer")
        self._stops = {opening[0], closing[0]}

    def _ids(self, text: str, special: bool) -> list[int]:
        raw = text.encode("utf-8")
        out = (_I * CONTEXT)()
        n = self.lib.tokenize(self.vocab, raw, len(raw), out, CONTEXT, False, special)
        if not 0 <= n <= CONTEXT:
            raise ValueError("Prompt exceeds the 512-token context")
        return out[:n]

    def tokenize(self, messages: list[dict[str, str]]) -> list[int]:
        """Count the full formatted input before allocating any KV context."""
        if not self._release.alive:
            raise RuntimeError("Closed model")
        if not messages:
            raise ValueError("Missing messages")
        tokens = []
        for message in messages:
            role, content = message.get("role"), message.get("content")
            if role not in ("user", "assistant", "system") or not isinstance(content, str):
                raise ValueError("Expected a text message with a supported role")
            # Only server delimiters may turn into actual control tokens.
            tokens.extend(self._ids("<|im_start|>", True))
            tokens.extend(self._ids(role + "\n" + content, False))
            tokens.extend(self._ids("<|im_end|>\n", True))
            if len(tokens) > CONTEXT:
                raise ValueError("Prompt exceeds the 512-token context")
        # Preserve the direct-answer prefill used by the scheduling experiment.
        tokens.extend(self._ids(_ANSWER_PREFIX, True))
        if len(tokens) > CONTEXT:
            raise ValueError("Prompt exceeds the 512-token context")
        return tokens

    def new(self, tokens: list[int]):
        if not self._release.alive:
            raise RuntimeError("Closed model")
        if not 2 <= len(tokens) <= CONTEXT or any(
            type(t) is not int or not 0 <= t < self.n_vocab for t in tokens
        ):
            raise ValueError("Invalid prompt tokens")
        session = _Session(self, tokens)
        self._sessions.add(session)
        return session

    def close(self):
        for session in list(self._sessions):
            session.close()
        self._release()


class _Session:
    def __init__(self, model, tokens):
        self.model = model
        self.lib = lib = model.lib
        p = lib.context_default_params()
        p.sizes[0] = p.sizes[1] = CONTEXT
        p.sizes[2] = 64
        p.threads = 3
        p.batch_threads = 3 if platform.system() == "Linux" else 5
        p.flags[1] = p.flags[3] = 0  # KQV and op offload
        self.prompt_tokens = n = len(tokens)
        self.ctx = lib.init_from_model(model.handle, p)
        if not self.ctx:
            raise RuntimeError("Failed to create KV context")
        self._release_ctx = weakref.finalize(self, lib.free, self.ctx)
        self.sampler = lib.sampler_init_greedy()
        if not self.sampler:
            self._release_ctx()
            raise RuntimeError("Failed to create greedy sampler")
        self._release_sampler = weakref.finalize(self, lib.sampler_free, self.sampler)
        self.decoder = codecs.getincrementaldecoder("utf-8")(errors="replace")
        self.done = False
        self.used = 0
        try:
            self._eval((_I * n)(*tokens), n - 1)
            self.pending = tokens[-1]
        except BaseException:
            self.close()
            raise

    def _eval(self, tokens, n):
        if self.used + n > CONTEXT:
            raise ValueError("Context full")
        batch = self.lib.batch_get_one(tokens, n)
        rc = self.lib.decode(self.ctx, batch)
        if rc != 0:
            raise RuntimeError(f"llama_decode returned {rc}")
        self.used += n

    def step(self) -> tuple[int, str, bool]:
        if self.done or not self._release_ctx.alive:
            raise RuntimeError("Session is finished")
        self._eval((_I * 1)(self.pending), 1)
        self.pending = token = self.lib.sampler_sample(self.sampler, self.ctx, -1)
        if not 0 <= token < self.model.n_vocab:
            raise RuntimeError("Invalid sampled token")
        self.done = (self.lib.vocab_is_eog(self.model.vocab, token)
                     or self.lib.vocab_is_control(self.model.vocab, token)
                     or token in self.model._stops)
        if self.done:
            return token, self.decoder.decode(b"", final=True), True
        buf = c.create_string_buffer(512)
        n = self.lib.token_to_piece(self.model.vocab, token, buf, len(buf), 0, False)
        if not 0 <= n <= len(buf):
            raise RuntimeError("Invalid token piece length")
        return token, self.decoder.decode(buf.raw[:n]), False

    def close(self):
        self._release_sampler()
        self._release_ctx()
