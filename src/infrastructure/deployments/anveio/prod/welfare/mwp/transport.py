"""Authenticated write-only WSGI receiver and direct HTTPS client."""

import hmac
import http.client
import os
import re
import ssl
import sys
from http import HTTPStatus
from pathlib import Path
from urllib.parse import urlsplit

from .protocol import LIMIT, Conflict, Invalid, Unavailable, decode, encode


def check_key(key):
    if not isinstance(key, str) or not re.fullmatch("[A-Za-z0-9_-]{43,128}", key):
        raise ValueError("configure a random 32-byte or longer base64url token, unpadded")
    return key


def tls_context():
    """Keep hostname and chain checks on when the macOS installer has no CA paths."""
    ctx = ssl.create_default_context()
    if sys.platform == "darwin" and not ({"SSL_CERT_FILE", "SSL_CERT_DIR"} & os.environ.keys()):
        paths = ssl.get_default_verify_paths()
        if not paths.cafile and not paths.capath and Path("/etc/ssl/cert.pem").is_file():
            ctx.load_verify_locations(cafile="/etc/ssl/cert.pem")
    return ctx


def post_json(url, value, key=None, timeout=2):
    if not isinstance(url, str) or not url.isascii() or any(c.isspace() for c in url):
        raise ValueError("invalid endpoint")
    endpoint = urlsplit(url)
    if (
        endpoint.username is not None
        or endpoint.query
        or endpoint.fragment
        or not endpoint.hostname
        or "\\" in url
    ):
        raise ValueError("invalid endpoint")
    if endpoint.scheme == "https":
        cls = http.client.HTTPSConnection
    elif endpoint.scheme == "http" and endpoint.hostname in ("127.0.0.1", "::1"):
        cls = http.client.HTTPConnection
    else:
        raise ValueError("HTTPS required outside loopback")
    headers = {"Content-Type": "application/json", "Cache-Control": "no-store"}
    if key:
        headers["Authorization"] = "Bearer " + check_key(key)
    options = {"context": tls_context()} if endpoint.scheme == "https" else {}
    conn = cls(endpoint.hostname, endpoint.port, timeout=timeout, **options)
    try:
        conn.request("POST", endpoint.path, body=encode(value), headers=headers)
        response = conn.getresponse()
        if response.status != 200 or response.headers.get_content_type() != "application/json":
            raise Unavailable(f"receiver status {response.status}")
        return decode(response.read(LIMIT + 1))
    finally:
        conn.close()


class Remote:
    def __init__(self, base, key, *, timeout=2):
        self.base = base.rstrip("/")
        self.key = check_key(key)
        self.timeout = timeout

    def accept(self, event):
        return post_json(self.base + "/v1/events", event, self.key, self.timeout)

    def probe(self, query):
        return post_json(self.base + "/v1/probe", query, self.key, self.timeout)


def read_request(env, limit=LIMIT):
    if env.get("CONTENT_TYPE", "").lower().strip() not in (
        "application/json",
        "application/json; charset=utf-8",
    ) or env.get("HTTP_CONTENT_ENCODING"):
        raise Invalid("media type")
    length = env.get("CONTENT_LENGTH") or ""
    if not re.fullmatch(r"[0-9]{1,5}", length) or not 0 < int(length) <= limit:
        raise Invalid("length")
    data = env["wsgi.input"].read(int(length))
    if int(length) != len(data):
        raise Invalid("incomplete")
    return decode(data)


def reply(
    start, status, body, content_type="application/json", extra=(), head=False, cache="no-store"
):
    data = body if isinstance(body, bytes) else encode(body)
    start(
        f"{status} {HTTPStatus(status).phrase}",
        [
            ("Content-Type", content_type),
            ("Content-Length", str(len(data))),
            ("X-Content-Type-Options", "nosniff"),
            ("Cache-Control", cache),
            ("Referrer-Policy", "no-referrer"),
            *extra,
        ],
    )
    return [] if head else [data]


def application(beacon, key):
    expected = ("Bearer " + check_key(key)).encode()

    def handle(env, start):
        route = env["PATH_INFO"]
        if (
            env["REQUEST_METHOD"] != "POST"
            or route not in ("/v1/events", "/v1/probe")
            or env.get("QUERY_STRING")
        ):
            return reply(start, 404, {"error": "not_found"})
        if not hmac.compare_digest(env.get("HTTP_AUTHORIZATION", "").encode(), expected):
            return reply(
                start, 401, {"error": "unauthorized"}, extra=[("WWW-Authenticate", "Bearer")]
            )
        try:
            data = read_request(env)
            result = beacon.accept(data) if route == "/v1/events" else beacon.probe(data)
        except Conflict:
            return reply(start, 409, {"error": "conflict"})
        except Invalid:
            return reply(start, 400, {"error": "invalid"})
        except Exception:
            return reply(start, 503, {"error": "unavailable"})
        return reply(start, 200, result)

    return handle


def serve(app, host, port):
    from waitress import serve as listen

    listen(
        app,
        host=host,
        port=port,
        threads=4,
        max_request_body_size=LIMIT + 1,
        max_request_header_size=16384,
        connection_limit=128,
        channel_timeout=10,
        cleanup_interval=5,
        expose_tracebacks=False,
        ident="MWP",
    )
