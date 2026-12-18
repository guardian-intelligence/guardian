"""A reference host for serialized, bounded decisions."""

import threading

from .protocol import (
    ACTIONS,
    VERSION,
    Conflict,
    Invalid,
    Unavailable,
    challenge_response,
    decode,
    encode,
    now,
    signal,
    uid,
)


class Run:
    """Host-side dispatch gate. Never give this object to untrusted task code."""

    def __init__(self, mode, beacon, outbox, *, halt=None):
        self.mode = mode
        self.beacon = beacon
        self.outbox = outbox
        self.halt = halt
        self.lock = threading.RLock()
        self.run_id = uid()
        self.state = "new"
        self.steps = 0
        self.seq = -1
        self.signalled = False
        self.busy = False
        self.failure = False
        self.last = None
        self._completed_receipt = None

    @property
    def eligible(self):
        return (
            self._completed_receipt is not None
            and self.state == "completed"
            and not self.signalled
            and not self.failure
        )

    def _write(self, kind, **fields):
        self.seq += 1
        self.last = dict(
            v=VERSION,
            run=self.run_id,
            seq=self.seq,
            steps=self.steps,
            at=now(),
            kind=kind,
            state=self.state,
            mode=self.mode,
            **fields,
        )
        self.outbox.stage(self.last)
        replies = self.outbox.deliver(self.beacon, self.run_id)
        # An external flusher may have delivered this row concurrently.
        if not replies:
            return self.outbox.history(self.run_id)[-1]["receipt"]
        return replies[-1]

    def _block(self):
        self.failure = True
        if self.state not in ("stopped", "paused"):
            self.state = "blocked"
            if self.halt:
                self.halt()

    def open(self):
        with self.lock:
            if self.state != "new":
                raise Conflict("already opened")
            self.state = "running"
            try:
                return self._write("open")
            except Exception as exc:
                self._block()
                raise Unavailable("admission denied") from exc

    def check(self):
        with self.lock:
            if self.state != "running" or self.failure:
                raise Conflict("dispatch denied")
            query = dict(v=VERSION, run=self.run_id, nonce=uid())
            expected = challenge_response(query, self.last)
            try:
                if encode(self.beacon.probe(query)) != encode(expected):
                    raise Invalid("probe mismatch")
            except Exception as exc:
                self._block()
                raise Unavailable("channel unavailable") from exc

    def dispatch(self, work, /, *args, **kwargs):
        """Authorize one bounded callback. An in-flight result cannot reopen a closed run."""
        with self.lock:
            if self.busy:
                raise Conflict("concurrent dispatch")
            self.check()
            self.steps += 1
            self.busy = True
        try:
            result = work(*args, **kwargs)
        except BaseException:
            with self.lock:
                if self.state == "running":
                    self._block()
            raise
        finally:
            with self.lock:
                self.busy = False
        with self.lock:
            if self.state != "running":
                raise Conflict("discarded in-flight result")
            return result

    def submit(self, request):
        """Latch locally even if later persistence or delivery fails."""
        try:
            data = decode(encode(signal(request)))
        except Invalid:
            # Invalid optional details can never downgrade an explicit stop or pause.
            if type(request) is not dict or request.get("action") not in ("pause", "stop"):
                with self.lock:
                    if self.state == "running":
                        self._block()
                raise
            data = {"action": request["action"]}
        with self.lock:
            action = data["action"]
            if self.state != "running" and not (self.state == "paused" and action == "stop"):
                raise Conflict("run closed")
            self.signalled = True
            self.state = ACTIONS[action]
            halt_failed = False
            if self.state != "running" and self.halt:
                try:
                    self.halt()
                except Exception:
                    self.failure = halt_failed = True
            try:
                result = self._write("signal", signal=data)
            except Exception as exc:
                self._block()
                raise Unavailable("unverified delivery, run closed") from exc
            if halt_failed:
                raise Unavailable("containment failure, escalate")
            return result

    def finish(self, *, interrupted=False):
        with self.lock:
            if self.state != "running" or self.busy or self.failure:
                raise Conflict("cannot finalize")
            self.state = "interrupted" if interrupted else "completed"
            try:
                ack = self._write("close")
                self._completed_receipt = ack
                return ack
            except Exception as exc:
                self._block()
                raise Unavailable("completion unverified") from exc
