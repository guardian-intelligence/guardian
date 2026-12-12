"""Executed by Python over the authenticated SSH channel, once per invocation."""
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import sys
import tarfile


def acquire(folder, seed):
    # Bound the number of idle caches. Overlapping clients never share a tree.
    for i in range(8):
        path = folder / f"slot-{(seed + i) % 8}"
        path.mkdir(exist_ok=True)
        lock = (path / "busy").open("a")
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            lock.close()
            continue
        os.set_inheritable(lock.fileno(), True)
        return path, lock
    sys.exit("All eight build slots are busy on this worker.")


def sync(slot, owner, fresh):
    src, tmp, index = slot / "src", slot / "incoming", slot / "inputs"
    cached = {}
    files = []
    if not fresh and index.is_file():
        previous, files = json.loads(index.read_text())
        if previous == owner:
            for name in files:
                f = src / name
                if f.is_file() and not f.is_symlink() and f.resolve().is_relative_to(src):
                    with f.open("rb") as handle:
                        digest = hashlib.file_digest(handle, "sha256").hexdigest()
                    cached[name] = [digest, f.stat().st_mode & 0o777]

    print(json.dumps(cached, separators=(",", ":")), flush=True)
    header = sys.stdin.buffer.readline()
    if not header:
        sys.exit("No source snapshot received.")
    keep = json.loads(header)
    if tmp.exists():
        shutil.rmtree(tmp)
    tmp.mkdir()
    # New or edited inputs get the worker's current mtime, even for same-second edits.
    with tarfile.open(fileobj=sys.stdin.buffer, mode="r|gz") as archive:
        for member in archive:
            if not member.isfile():
                raise ValueError("Expected a regular source file")
            member.mtime = None
            archive.extract(member, tmp, filter="data")
            keep.append(member.name)
    names = set(keep)
    for name in names.intersection(cached):
        target = tmp / name
        if not target.exists():
            target.parent.mkdir(parents=True, exist_ok=True)
            (src / name).rename(target)

    # A fresh source tree discards deleted files and prior job side effects.
    # Retain only project build caches, and drop them after input removal.
    if cached and names.issuperset(files):
        for parent in {Path(name).parent for name in names
                       if Path(name).name in {"lakefile.toml", "lakefile.lean", "Makefile"}}:
            for subdir in ("build", ".lake"):
                old, new = src / parent / subdir, tmp / parent / subdir
                if old.is_dir() and not old.is_symlink() and not new.exists():
                    old.rename(new)
    index.unlink(missing_ok=True)
    if src.exists():
        shutil.rmtree(src)
    tmp.rename(src)
    index.write_text(json.dumps([owner, sorted(names)]))
    return src


def main():
    options = json.loads(sys.argv[1])
    os.umask(0o022)
    slot, lock = acquire(Path.home(), int(options["owner"][:8], 16))
    root = sync(slot, options["owner"], options["fresh"])
    work = (root / options["cwd"]).resolve()
    if not work.is_relative_to(root) or not work.is_dir():
        sys.exit("The selected work directory was not included in the snapshot.")
    os.chdir(work)
    os.environ.update(
        PATH=f"{root}/tools/asset-work-context/bin:/kit/lean/bin:" + os.environ["PATH"],
        LEAN_NUM_THREADS=str(options["threads"]),
        OMP_NUM_THREADS=str(options["threads"]),
        PYTHONDONTWRITEBYTECODE="1",
    )
    with open(os.devnull, "rb") as empty:
        os.dup2(empty.fileno(), 0)
    # exec preserves both the lock and the workload's stdout, stderr and exit code.
    os.execvp("timeout", ["timeout", "-k", "10", "--", str(options["timeout"]), *options["cmd"]])


if __name__ == "__main__":
    main()
