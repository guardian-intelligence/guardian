"""Temporary Anveio voice pilot. One origin, no DNS, no cookies, no body logs."""

import hashlib
import hmac
import http.client
import ipaddress
import json
import re
import ssl
import sys
import threading
import time
from http import HTTPStatus
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SETTINGS = json.loads((ROOT / "origin.json").read_text())
HOST = str(ipaddress.IPv4Address(SETTINGS["address"]))
DEADLINE = SETTINGS["expires"]
PEM = (ROOT / "trial.pem").read_text()
CERT = ssl.PEM_cert_to_DER_cert(PEM)
CTX = ssl.SSLContext(ssl.PROTOCOL_TLS_CLIENT)
CTX.load_verify_locations(cadata=PEM)
CTX.minimum_version = ssl.TLSVersion.TLSv1_2
CTX.verify_flags |= ssl.VERIFY_X509_PARTIAL_CHAIN
ORIGIN = "https://anveio.com"
POST = {"/chat/turn": 950000, "/chat/session": 300}
GET = {"/chat", "/chat/", "/chat/status"}
ASSETS = re.compile(r"/chat/assets/[a-zA-Z0-9][-a-zA-Z0-9._]{0,68}")
CLOSED = b"The temporary Anveio Chat trial has ended."
SAFE = [
    ("X-Content-Type-Options", "nosniff"),
    ("X-Frame-Options", "DENY"),
    ("Referrer-Policy", "no-referrer"),
    ("X-Robots-Tag", "noindex, nofollow"),
    ("Permissions-Policy", "microphone=(self), camera=(self), geolocation=()"),
    (
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: blob:; media-src 'self' blob:; worker-src 'self' blob:; "
        "connect-src 'self' blob: https://generativelanguage.googleapis.com wss://generativelanguage.googleapis.com; "
        "frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'",
    ),
]


class Window:
    def __init__(self):
        self.lock = threading.Lock()
        self.time = time.monotonic()
        self.remaining = 60.0

    def take(self):
        with self.lock:
            now = time.monotonic()
            self.remaining = min(60, self.remaining + 10 * (now - self.time))
            self.time = now
            if self.remaining < 1:
                return False
            self.remaining -= 1
            return True


budget = Window()


def app(env, start):
    method = env["REQUEST_METHOD"]
    path = env["PATH_INFO"]

    def status(code, message=b""):
        fields = [("Content-Type", "text/plain; charset=utf-8"), ("Cache-Control", "no-store")]
        start("%d %s" % (code, HTTPStatus(code).phrase), SAFE + fields)
        return [b"" if method == "HEAD" else message]

    if path == "/health":
        return status(200, b"ok")
    if time.time() >= DEADLINE:
        return status(410, CLOSED)
    post = method == "POST" and path in POST
    if not post and not (method in ("GET", "HEAD") and (path in GET or ASSETS.fullmatch(path))):
        return status(404)
    if not budget.take():
        return status(429)
    headers = {"Accept-Encoding": "identity", "Connection": "close"}
    body = None
    # Never forward credentials meant for other Anveio applications.
    if post or path == "/chat/status":
        auth = env.get("HTTP_AUTHORIZATION", "")
        if re.fullmatch(r"Bearer [a-zA-Z0-9_-]{43,96}", auth):
            headers["Authorization"] = auth
        elif post:
            return status(401)
    if post:
        if env.get("HTTP_ORIGIN") != ORIGIN:
            return status(403)
        if env.get("CONTENT_TYPE", "").split(";", 1)[0].lower() != "application/json":
            return status(415)
        size = env.get("CONTENT_LENGTH", "")
        if not size.isdecimal() or len(size) > 6 or not 0 < int(size) <= POST[path]:
            return status(413)
        body = env["wsgi.input"].read(int(size))
        if len(body) != int(size):
            return status(400)
        headers.update({"Origin": ORIGIN, "Content-Type": "application/json"})

    link = http.client.HTTPSConnection(HOST, 8443, context=CTX, timeout=5)
    try:
        link.connect()
        # Bind this pilot to its unique leaf even if its IPv4 address is recycled.
        if not hmac.compare_digest(link.sock.getpeercert(binary_form=True), CERT):
            link.close()
            return status(503)
        link.sock.settimeout(45 if post else 15)
        link.request(method, path, body=body, headers=headers)
        reply = link.getresponse()
    except (OSError, http.client.HTTPException):
        link.close()
        return status(503, b"Voice preview offline.")
    if reply.status != 200:
        link.close()
        return status(reply.status if reply.status in (400, 401, 402, 403, 404, 410, 413, 415, 429) else 502)

    cache = "private, max-age=600, no-transform" if ASSETS.fullmatch(path) else "no-store, no-transform"
    fields = [("Content-Type", reply.getheader("Content-Type", "application/octet-stream")), ("Cache-Control", cache)]
    if reply.length is not None and method != "HEAD":
        fields.append(("Content-Length", str(reply.length)))
    if post:
        fields.append(("X-Accel-Buffering", "no"))
    start("200 OK", SAFE + fields)
    if method == "HEAD":
        link.close()
        return [b""]

    def stream():
        try:
            while chunk := reply.read1(65536):
                yield chunk
        finally:
            link.close()

    return stream()


if __name__ == "__main__":
    wheel = ROOT / "waitress-3.0.2-py3-none-any.whl"
    if hashlib.sha256(wheel.read_bytes()).hexdigest() != (
        "c56d67fd6e87c2ee598b76abdd4e96cfad1f24cacdea5078d382b1f9d7b5ed2e"
    ):
        raise RuntimeError("Invalid Waitress digest")
    sys.path.insert(0, str(wheel))
    from waitress import serve

    serve(
        app,
        host="0.0.0.0",
        port=8080,
        threads=8,
        connection_limit=48,
        max_request_body_size=951000,
        max_request_header_size=16384,
        inbuf_overflow=1000000,
        outbuf_overflow=20 * 1024 * 1024,
        outbuf_high_watermark=1024 * 1024,
        channel_timeout=95,
        channel_request_lookahead=1,
        expose_tracebacks=False,
        log_socket_errors=False,
    )
