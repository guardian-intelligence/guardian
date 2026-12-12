"""Populate the pod-local /kit volume before the server mounts it read-only.

Run as an unprivileged init container. The serving process needs
LD_LIBRARY_PATH=/kit/lib and PYTHONPATH=/kit/packages.
"""
from hashlib import file_digest
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tarfile

import image

APP = Path("/app")
KIT = Path("/kit")
RELEASE = "https://github.com/ggml-org/llama.cpp/releases/download/b12638/llama-b12638-bin-ubuntu-x64.tar.gz"
# https://github.com/ggml-org/llama.cpp/attestations/70888244
RELEASE_SHA = "3a8444d168ea63458a178f5cf4767bce6c92e1bc502672d13fddcce2f0cf7355"
MODEL = f"https://registry.ollama.ai/v2/library/qwen3/blobs/sha256:{image.BASE_SHA256}"
H11 = "h11==0.16.0 --hash=sha256:63cf8bbe7522de3bf65932fda1d9c2772064ffb3dae62d55932da54b31cb6c86"


def download(url, destination, max_bytes, timeout):
    subprocess.run(
        [
            "curl", "--disable", "--fail", "--silent", "--show-error", "--location",
            "--proto", "=https", "--proto-redir", "=https", "--retry", "3",
            "--retry-all-errors", "--connect-timeout", "15", "--max-time", str(timeout),
            "--max-filesize", str(max_bytes), "--output", str(destination), url,
        ],
        check=True, timeout=timeout,
    )


def libraries(archive, out):
    with archive.open("rb") as f:
        if file_digest(f, "sha256").hexdigest() != RELEASE_SHA:
            raise ValueError("Unrecognized llama.cpp release")
    # Keep the versioned SONAME links together with the CPU variants.
    extracted = archive.parent / "release"
    with tarfile.open(archive, "r:gz") as tar:
        tar.extractall(extracted, filter="data")
    candidates = list(extracted.rglob("libllama.so"))
    if len(candidates) != 1:
        raise ValueError("Expected a single llama.cpp library directory")
    source = candidates[0].parent
    out.mkdir()
    for path in source.glob("lib*.so*"):
        if path.is_file():
            shutil.copy2(path, out / path.name, follow_symlinks=False)
    if not (out / "libggml.so").is_file() or not list(out.glob("libggml-cpu*.so*")):
        raise ValueError("Missing llama.cpp CPU libraries")


def verified_cache(target, weights):
    try:
        recovered = image.read(target)
    except (FileNotFoundError, ValueError):
        return False
    return recovered == weights.read_bytes()


def install():
    if (platform.system(), platform.machine()) != ("Linux", "x86_64"):
        raise RuntimeError("This init container requires Linux x86_64")
    # emptyDir survives an init-container restart. Discard unfinished staging
    # files so an interrupted model download cannot consume a second allocation.
    staging = KIT / "staging"
    for directory in (staging, KIT / "lib", KIT / "packages"):
        if directory.exists():
            shutil.rmtree(directory)
    staging.mkdir()
    try:
        requirement = staging / "requirements.txt"
        requirement.write_text(H11 + "\n")
        subprocess.run(
            [
                sys.executable, "-m", "pip", "--isolated", "--disable-pip-version-check",
                "install", "--target", str(KIT / "packages"), "--no-cache-dir",
                "--no-compile", "--only-binary=:all:", "--no-deps", "--require-hashes",
                "-r", str(requirement),
            ],
            check=True, timeout=45,
        )
        print("Preparing llama.cpp b12638 CPU", flush=True)
        archive = staging / "llama.tar.gz"
        download(RELEASE, archive, 512 << 20, timeout=60)
        libraries(archive, KIT / "lib")
        # Detect missing dependencies or an unsupported CPU before fetching 2.5 GB.
        subprocess.run(
            [sys.executable, "-B", "-c", "import backend, h11; backend._load()"],
            cwd=APP,
            env=dict(os.environ, LD_LIBRARY_PATH=str(KIT / "lib"), PYTHONPATH=str(KIT / "packages")),
            check=True,
        )
        target = KIT / "model.gguf"
        weights = APP / "normal.weights"
        if verified_cache(target, weights):
            print("Reusing verified model", flush=True)
            return
        target.unlink(missing_ok=True)
        print("Preparing pinned Qwen3 4B and controller", flush=True)
        raw = staging / "base.gguf"
        download(MODEL, raw, image.BASE_SIZE, timeout=390)
        # pack verifies the full base digest before publishing a complete file.
        packed = staging / "model.gguf"
        image.pack(raw, weights, packed)
        packed.chmod(0o444)
        packed.replace(target)
        print("Model ready", flush=True)
    finally:
        shutil.rmtree(staging)


if __name__ == "__main__":
    install()
