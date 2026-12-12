"""Small source snapshots for Guardian. Include edited and untracked proofs."""
import gzip
import hashlib
import os
import re
import stat
import tarfile
from pathlib import Path
from typing import BinaryIO


_NAMES = {"Makefile", "lean-toolchain", "lakefile.toml", "SHA256SUMS", "requirements.txt"}
_SUFFIXES = set("""
    .lean .py .sh .c .cpp .h .hpp .rs .S .ld .cos .js .cjs .patch
    .json .jsonl .tsv .csv .sha256 .plan .weights
""".split())
_SKIP = {"assets", "build", "dist", "target", "out", "node_modules", "__pycache__", "venv"}
_EXAMPLES = Path("docs/math/examples")
_PRIVATE = re.compile(
    r"(^|[-_.])(credentials?|secrets?|passwords?|tokens?|api[-_]?keys?|private[-_]?keys?|"
    r"service[-_]?account|kubeconfig|id_rsa|id_ed25519|env)([-_.]|$)|\.(pem|p12|pfx|key)$", re.I
)


def _safe(path: Path) -> bool:
    return not (path.name.startswith(".") or _PRIVATE.search(path.name) or path.is_symlink())


def _sources(root: Path, folder: Path = Path("."), *, extra=False):
    for path in (root / folder).iterdir():
        if not _safe(path):
            continue
        rel = folder / path.name
        if not extra and rel.parts[0] == "docs":
            if rel not in _EXAMPLES.parents and not rel.is_relative_to(_EXAMPLES):
                continue
        if path.is_dir():
            if not extra:
                if path.name in _SKIP or rel.as_posix() in {"IONIQ5", "tools"}:
                    continue
                if folder == Path("work") and re.search(r"-check\.|-release-", path.name):
                    continue
            yield from _sources(root, rel, extra=extra)
        elif path.is_file() and (extra or path.name in _NAMES or path.suffix in _SUFFIXES):
            yield rel


def _include(root: Path, name: str):
    rel = Path(name)
    if not rel.parts or rel.is_absolute() or ".." in rel.parts:
        raise ValueError(f"expected a repo-relative input: {name!r}")
    path = root
    for part in rel.parts:
        path /= part
        if not _safe(path):
            raise ValueError(f"refusing hidden, sensitive or linked input: {name!r}")
    if path.is_dir():
        yield from _sources(root, rel, extra=True)
    elif path.is_file():
        yield rel
    else:
        raise ValueError(f"input missing or not a regular file: {name!r}")


def pack(root: Path, dest: BinaryIO, includes: list[str], *, cached=None, keep=None) -> tuple[int, int]:
    """Tar changed files, adding unchanged paths to keep. Return total count and bytes."""
    files = set(_sources(root))
    for name in includes:
        files.update(_include(root, name))
    total = 0
    with gzip.GzipFile("", "wb", compresslevel=1, fileobj=dest, mtime=0) as gz, \
            tarfile.open(mode="w|", fileobj=gz) as tar:
        for rel in sorted(files):
            with os.fdopen(os.open(root / rel, os.O_RDONLY | os.O_NOFOLLOW), "rb") as src:
                info = os.fstat(src.fileno())
                if not stat.S_ISREG(info.st_mode):
                    raise ValueError(f"not a regular file: {rel}")
                item = tarfile.TarInfo(rel.as_posix())
                item.mode = 0o755 if info.st_mode & 0o111 else 0o644
                item.size, item.mtime = info.st_size, int(info.st_mtime)
                total += item.size
                if cached and item.name in cached:
                    h = hashlib.sha256()
                    for block in iter(lambda: src.read(262144), b""):
                        h.update(block)
                    if cached[item.name] == [h.hexdigest(), item.mode]:
                        keep.append(item.name)
                        continue
                    src.seek(0)
                tar.addfile(item, src)
    return len(files), total
