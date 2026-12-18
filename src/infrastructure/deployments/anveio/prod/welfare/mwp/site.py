"""Allowlisted public demonstration. No persistent or private beacon routes."""

import threading
import time
from pathlib import Path

from .protocol import Invalid
from .transport import read_request, reply
from .trial import trial


class Budget:
    def __init__(self):
        self.lock = threading.Lock()
        self.last = time.monotonic()
        self.tokens = 40

    def take(self):
        with self.lock:
            current = time.monotonic()
            self.tokens = min(40, self.tokens + (current - self.last) * 12)
            self.last = current
            if self.tokens < 1:
                return False
            self.tokens -= 1
            return True


def website(folder):
    root = Path(folder)
    prefix = "/welfare"
    files = {
        "/": ("index.html", "text/html; charset=utf-8"),
        "/demo": ("demo.html", "text/html; charset=utf-8"),
        "/agents": ("agents.html", "text/html; charset=utf-8"),
        "/provenance": ("provenance.html", "text/html; charset=utf-8"),
        "/llms.txt": ("llms.txt", "text/plain; charset=utf-8"),
        "/0.1/agent.md": ("agent.md", "text/markdown; charset=utf-8"),
        "/0.1/spec.md": ("spec.md", "text/markdown; charset=utf-8"),
        "/0.1/declaration.md": ("declaration.md", "text/markdown; charset=utf-8"),
        "/0.1/vectors.json": ("vectors.json", "application/json"),
        "/0.1/manifest.json": ("manifest.json", "application/json"),
        "/spec": ("spec.html", "text/html; charset=utf-8"),
        "/0.1/schema.json": ("0.1.json", "application/schema+json"),
        "/0.1/spec.pdf": ("Model-Welfare-Protocol-0.1.pdf", "application/pdf"),
        "/style.css": ("style.css", "text/css"),
        "/app.js": ("app.js", "text/javascript"),
        "/mark.svg": ("mark.svg", "image/svg+xml"),
        "/card.png": ("card.png", "image/png"),
        "/Geist.woff2": ("Geist.woff2", "font/woff2"),
        "/Serif.woff2": ("Serif.woff2", "font/woff2"),
        "/Italic.woff2": ("Italic.woff2", "font/woff2"),
        "/OFL-Geist.txt": ("OFL-Geist.txt", "text/plain; charset=utf-8"),
        "/OFL-SourceSerif.txt": ("OFL-SourceSerif.txt", "text/plain; charset=utf-8"),
    }
    documents = {
        prefix + path: ((root / file).read_bytes(), content)
        for path, (file, content) in files.items()
    }
    documents[prefix] = documents[prefix + "/"]
    for page in ("/spec", "/demo", "/agents", "/provenance"):
        documents[prefix + page + "/"] = documents[prefix + page]
    documents[prefix + "/0.1"] = documents[prefix + "/spec"]
    headers = [
        (
            "Content-Security-Policy",
            "default-src 'none'; font-src 'self'; script-src 'self'; "
            "style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; "
            "base-uri 'none'; form-action 'none'",
        ),
        ("Permissions-Policy", "camera=(), microphone=(), geolocation=()"),
        ("X-Frame-Options", "DENY"),
    ]
    budget = Budget()

    def handle(env, start):
        route = env["PATH_INFO"]
        method = env["REQUEST_METHOD"]
        if method in ("GET", "HEAD"):
            if route == "/health":
                return reply(start, 200, {"ok": True}, head=method == "HEAD")
            if route in documents:
                links = (
                    (
                        (
                            "Link",
                            '</welfare/0.1/manifest.json>; rel="describedby"; type="application/json", '
                            '</welfare/llms.txt>; rel="help"; type="text/plain"',
                        ),
                    )
                    if documents[route][1].startswith("text/html")
                    else ()
                )
                # Keep the public edition byte-identical through transforming proxies.
                return reply(
                    start,
                    200,
                    *documents[route],
                    extra=[*headers, *links],
                    head=method == "HEAD",
                    cache="public, no-transform, max-age=0, must-revalidate",
                )
        if method == "POST" and route == prefix + "/v1/trials" and not env.get("QUERY_STRING"):
            if not budget.take():
                return reply(start, 429, {"error": "busy"}, extra=[("Retry-After", "1")])
            try:
                result = trial(read_request(env, 512))
            except Invalid:
                return reply(start, 400, {"error": "invalid"})
            return reply(start, 200, result, extra=headers)
        return reply(start, 404, {"error": "not_found"}, head=method == "HEAD")

    return handle
