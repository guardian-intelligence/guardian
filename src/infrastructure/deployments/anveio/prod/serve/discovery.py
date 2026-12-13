"""Provider documents and the last fixed, synthetic startup check.

No inbound request initiates inference or controls an outbound URL.
"""
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, HTTPServer
import json
from pathlib import Path
from threading import Thread
from time import sleep

from catalog import MODEL, provider_models
import smoke

ROOT = Path(__file__).parent
ARMS = dict(zip(("weighted", "baseline"), smoke.BASES, strict=True))
CTYPE = "application/json"
PLAIN = "text/plain; charset=utf-8"


def encode(value):
    return json.dumps(value, allow_nan=False, separators=(",", ":")).encode()


DOCUMENTS = {
    "/health": (CTYPE, encode({"status": "ok"})),
    "/models": (CTYPE, encode(provider_models())),
    "/inference-terms": (PLAIN, (ROOT / "terms.txt").read_bytes()),
    "/inference-privacy": (PLAIN, (ROOT / "privacy.txt").read_bytes()),
}


def probe(publish, pause=sleep, attempts=16):
    # Once per discovery pod, wait for each route before spending inference
    # tokens. No retries after either POST. A failed check needs investigation.
    states = {name: "waiting" for name in ARMS}
    results, issues = {}, {}

    def snapshot():
        publish(encode(dict(model=MODEL, checked_at=datetime.now(timezone.utc).isoformat(),
                            synthetic=True, endpoints=states, probe_errors=issues,
                            json_and_stream_match_across_hosts=(
                                results["weighted"] == results["baseline"]
                                if len(results) == len(ARMS) else None))))

    for i in range(attempts):
        for arm, base in ARMS.items():
            if states[arm] != "waiting":
                continue
            try:
                smoke.available(base)
            except Exception as e:
                issues[arm] = str(e) if isinstance(e, smoke.ProbeError) else "invalid_catalog"
                if i == attempts-1:
                    states[arm] = "probe_unavailable"
                continue
            issues.pop(arm,None)
            states[arm] = "testing"
            snapshot()
            try:
                normal = smoke.check(base, False)
                streamed = smoke.check(base, True)
                if normal != streamed:
                    raise ValueError("Mismatched responses")
                results[arm] = normal
                states[arm] = "passed"
            except Exception as e:
                issues[arm] = str(e) if isinstance(e, smoke.ProbeError) else "invalid_response"
                states[arm] = "failed"
        snapshot()
        if "waiting" not in states.values():
            break
        if i+1 < attempts:
            pause(45)


class Handler(BaseHTTPRequestHandler):
    timeout = 4
    server_version = "Anveio"
    sys_version = ""

    def log_message(self, *args):
        pass

    def do_GET(self):
        route = self.path.partition("?")[0]
        if route == "/inference-check":
            document = CTYPE, self.server.report
        else:
            document = DOCUMENTS.get(route)
        content, body = document or (PLAIN, b"Not found\n")
        self.send_response(200 if document else 404)
        self.send_header("Content-Type", content)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command == "GET":
            self.wfile.write(body)

    do_HEAD = do_GET


if __name__ == "__main__":
    with HTTPServer(("0.0.0.0", 8080), Handler) as server:
        server.report = encode(dict(synthetic=True, status="starting"))
        worker = Thread(target=probe, args=(lambda data: setattr(server, "report", data),),
                        daemon=True)
        worker.start()
        server.serve_forever()
