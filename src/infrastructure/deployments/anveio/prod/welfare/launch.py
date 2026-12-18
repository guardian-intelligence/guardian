"""Start the bounded public demo with vendored, hash-verified Waitress."""
import hashlib
import sys
from pathlib import Path

BASE = Path(__file__).absolute().parent
WHEEL = BASE / "waitress-3.0.2-py3-none-any.whl"
if hashlib.sha256(WHEEL.read_bytes()).hexdigest() != (
    "c56d67fd6e87c2ee598b76abdd4e96cfad1f24cacdea5078d382b1f9d7b5ed2e"
):
    raise RuntimeError("Unrecognized server wheel")
sys.path[:0] = [str(BASE), str(WHEEL)]

from mwp.site import website
from mwp.transport import serve
from mwp.trial import trial

if __name__ == "__main__":
    result = trial({"signal": {"action": "stop"}, "outage": True})
    if result["executed"] != [1, 2, 3] or result["replayed"] != 1 or result["eligible"]:
        raise RuntimeError("Stop check failed")
    serve(website(BASE), "0.0.0.0", 8080)
