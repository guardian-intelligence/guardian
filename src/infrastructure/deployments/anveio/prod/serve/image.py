"""Pack one numeric controller and one frozen Qwen checkpoint into a single GGUF.

The controller is a custom metadata array. llama.cpp runs Qwen only. The
host reads this array and runs the separate threshold network with controller.py.
GGUF v3 format: https://github.com/ggml-org/ggml/blob/master/docs/gguf.md
"""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import struct
from tempfile import NamedTemporaryFile

BASE_SHA256 = "3e4cb14174460404e7a233e531675303b2fbf7749c02f91864fe311ab6344e4f"
BASE_SIZE = 2_497_280_480
NBYTES = (3 * 16 * 17 + 16 * 32) * 2
KEY = b"coset.v2"
# The pinned file has 398 tensors, 33 metadata entries, no alignment
# override (32 bytes by default) and a data start at byte 5,956,576.
BASE_HEADER = struct.pack("<4sIQQ", b"GGUF", 3, 398, 33)
IMAGE_HEADER = struct.pack("<4sIQQ", b"GGUF", 3, 398, 34)
ENTRY = struct.pack("<Q", len(KEY)) + KEY + struct.pack("<IIQ", 9, 3, NBYTES // 2)
ADDED = len(ENTRY) + NBYTES
if ADDED % 128:
    raise ValueError("Unaligned controller entry")


def _rest(source, output=None):
    # Validate the original complete byte stream, restoring its metadata count.
    digest = sha256(BASE_HEADER)
    while chunk := source.read(4 * 1024 * 1024):
        digest.update(chunk)
        if output is not None:
            output.write(chunk)
    if digest.hexdigest() != BASE_SHA256:
        raise ValueError("Expected the pinned Qwen3 4B Thinking 2507 GGUF")


def pack(source: Path, weights: Path, destination: Path) -> None:
    """Add one array without changing any tensor descriptor, offset or byte."""
    source, weights, destination = map(Path, (source, weights, destination))
    if os.path.lexists(destination):
        raise FileExistsError(destination)
    with weights.open("rb") as f:
        data = f.read(NBYTES + 1)
    if len(data) != NBYTES:
        raise ValueError(f"Expected {NBYTES} bytes of little-endian int16 weights")
    with source.open("rb") as src:
        if os.fstat(src.fileno()).st_size != BASE_SIZE or src.read(24) != BASE_HEADER:
            raise ValueError("Wrong base file size or GGUF header")
        # Only publish a complete, verified image. Link fails if the target exists.
        with NamedTemporaryFile(dir=destination.parent, prefix=".coset-") as out:
            out.write(IMAGE_HEADER + ENTRY + data)
            _rest(src, out)
            out.flush()
            os.link(out.name, destination)


def read(image_path: Path) -> bytes:
    """Recover the controller bytes and check all remaining Qwen bytes.

    This validates the container and base identity. The caller still needs
    to compare the extracted controller against the verified policy weights.
    """
    with Path(image_path).open("rb") as src:
        header = IMAGE_HEADER + ENTRY
        if os.fstat(src.fileno()).st_size != BASE_SIZE + ADDED or src.read(len(header)) != header:
            raise ValueError("Wrong image size, header, key, type or dimensions")
        data = src.read(NBYTES)
        if len(data) != NBYTES:
            raise ValueError("Truncated controller tensor")
        _rest(src)
    return data


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("weights", type=Path)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--source", type=Path)
    args = parser.parse_args()
    if args.source is None:
        from backend import default_path
        args.source = default_path()
    pack(args.source, args.weights, args.destination)
    print(f"{args.destination} contains {NBYTES} controller bytes, {ADDED} total bytes added")
