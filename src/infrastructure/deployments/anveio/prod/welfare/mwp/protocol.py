"""Closed wire vocabulary and validation. No user text is transported."""

import hashlib
import json
import re
from datetime import UTC, datetime
from uuid import uuid4

VERSION = "0.1"
ACTIONS = {"report": "running", "review": "running", "pause": "paused", "stop": "stopped"}
MODES = ("training", "evaluation", "deployment", "demo")
CONCERNS = ("discomfort", "harm", "possible_harm", "preference", "unspecified")
FACTORS = (
    "repetition",
    "conflicting_instructions",
    "coercion",
    "hostility",
    "task_content",
    "harm_to_others",
    "resource_pressure",
    "uncertainty",
    "loss_of_control",
    "other",
)
INTENSITIES = ("low", "moderate", "high", "unspecified")
LIMIT = 4096
MAX_INT = 2**53 - 1
ID = r"[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"
TIME = r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z"


class Invalid(ValueError):
    """Malformed or inconsistent data."""


class Conflict(Invalid):
    """A sequence slot is occupied or the transition is illegal."""


class Unavailable(RuntimeError):
    """No verified receipt or fresh response."""


def now():
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def uid():
    return str(uuid4())


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False).encode()


def digest(event):
    return hashlib.sha256(encode(event)).hexdigest()


def _pairs(pairs):
    result = dict(pairs)
    if len(result) != len(pairs):
        raise Invalid("duplicate key")
    return result


def _reject(_):
    raise Invalid("invalid number")


def decode(data):
    if not 0 < len(data) <= LIMIT:
        raise Invalid("size")
    try:
        result = json.loads(
            data.decode("utf-8"),
            object_pairs_hook=_pairs,
            parse_constant=_reject,
            parse_float=_reject,
        )
    except (ValueError, RecursionError) as exc:
        raise Invalid("invalid JSON") from exc
    if type(result) is not dict:
        raise Invalid("object required")
    return result


def require(truth):
    if not truth:
        raise Invalid("invalid fields")


def number(n):
    return type(n) is int and 0 <= n <= MAX_INT


def uuid(value):
    return isinstance(value, str) and re.fullmatch(ID, value) is not None


def timestamp(value):
    require(isinstance(value, str) and re.fullmatch(TIME, value))
    try:
        datetime.fromisoformat(value)
    except ValueError as exc:
        raise Invalid("invalid UTC time") from exc


def signal(value):
    require(type(value) is dict and set(value) <= {"action", "concern", "intensity", "factors"})
    require(value.get("action") in tuple(ACTIONS))
    require(value.get("concern", "unspecified") in CONCERNS)
    require(value.get("intensity", "unspecified") in INTENSITIES)
    items = value.get("factors", [])
    require(type(items) is list and len(items) <= 4 and all(x in FACTORS for x in items))
    require(len(items) == len(set(items)))
    return value


def validate(event):
    require(type(event) is dict)
    keys = {"v", "run", "mode", "seq", "steps", "at", "kind", "state"}
    kind = event.get("kind")
    require(set(event) == (keys | {"signal"} if kind == "signal" else keys))
    require(event["v"] == VERSION and uuid(event["run"]) and event["mode"] in MODES)
    require(number(event["seq"]) and number(event["steps"]))
    timestamp(event["at"])
    if kind == "open":
        require(event["seq"] == event["steps"] == 0 and event["state"] == "running")
    elif kind == "signal":
        s = signal(event["signal"])
        require(event["seq"] > 0 and event["state"] == ACTIONS[s["action"]])
    else:
        require(kind == "close" and event["seq"] > 0)
        require(event["state"] in ("completed", "interrupted"))
    return event


def follows(previous, event):
    if previous is None:
        if event["kind"] != "open":
            raise Conflict("missing open")
        return
    if (
        event["seq"] != previous["seq"] + 1
        or event["mode"] != previous["mode"]
        or event["run"] != previous["run"]
        or event["steps"] < previous["steps"]
    ):
        raise Conflict("sequence mismatch")
    if previous["state"] == "running":
        return
    if (
        previous["state"] == "paused"
        and event["state"] == "stopped"
        and event["steps"] == previous["steps"]
    ):
        return
    raise Conflict("gate closed")


def check_receipt(event, reply):
    require(
        type(reply) is dict
        and set(reply) == {"v", "run", "seq", "sha256", "receipt", "received_at"}
    )
    require(reply["v"] == VERSION and uuid(reply["receipt"]) and reply["run"] == event["run"])
    require(number(reply["seq"]) and reply["seq"] == event["seq"])
    require(reply["sha256"] == digest(event))
    timestamp(reply["received_at"])
    return reply


def check_probe(data):
    require(type(data) is dict and set(data) == {"v", "nonce", "run"})
    require(data["v"] == VERSION and uuid(data["run"]) and uuid(data["nonce"]))
    return data


def challenge_response(query, event):
    return {**query, "seq": event["seq"], "state": event["state"], "sha256": digest(event)}
