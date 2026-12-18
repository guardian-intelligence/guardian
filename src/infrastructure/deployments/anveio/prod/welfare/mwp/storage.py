"""SQLite persistence. Use separate files and OS identities on both sides."""

import sqlite3
import threading
from datetime import UTC, datetime, timedelta

from .protocol import (
    VERSION,
    Conflict,
    Invalid,
    challenge_response,
    check_probe,
    check_receipt,
    decode,
    digest,
    encode,
    follows,
    now,
    uid,
    validate,
)


class Database:
    def __init__(self, path):
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, timeout=2, check_same_thread=False)
        self.db.execute("PRAGMA synchronous=FULL")
        self.db.execute("PRAGMA foreign_keys=ON")

    def close(self):
        self.db.close()

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()


class Beacon(Database):
    """One trust domain per database. The write API exposes no inbox access."""

    def __init__(self, path):
        super().__init__(path)
        self.db.executescript("""
        CREATE TABLE IF NOT EXISTS events (
          run TEXT, seq INTEGER, body BLOB NOT NULL, ack BLOB NOT NULL,
          id TEXT UNIQUE NOT NULL, received TEXT NOT NULL, needs_review INTEGER NOT NULL,
          PRIMARY KEY(run,seq)
        );
        CREATE TABLE IF NOT EXISTS reviews (
          id TEXT PRIMARY KEY REFERENCES events(id) ON DELETE CASCADE,
          outcome TEXT NOT NULL, reviewed TEXT NOT NULL
        );
        """)

    def latest(self, run):
        row = self.db.execute(
            "SELECT body FROM events WHERE run=? ORDER BY seq DESC LIMIT 1", (run,)
        ).fetchone()
        return decode(row[0]) if row else None

    def accept(self, event):
        validate(event)
        body = encode(event)
        with self.lock, self.db:
            self.db.execute("BEGIN IMMEDIATE")
            row = self.db.execute(
                "SELECT body,ack FROM events WHERE run=? AND seq=?", (event["run"], event["seq"])
            ).fetchone()
            if row:
                if row[0] != body:
                    raise Conflict("different event at this sequence")
                return decode(row[1])
            follows(self.latest(event["run"]), event)
            ack = dict(
                v=VERSION,
                run=event["run"],
                seq=event["seq"],
                sha256=digest(event),
                receipt=uid(),
                received_at=now(),
            )
            self.db.execute(
                "INSERT INTO events VALUES(?,?,?,?,?,?,?)",
                (
                    event["run"],
                    event["seq"],
                    body,
                    encode(ack),
                    ack["receipt"],
                    ack["received_at"],
                    int(event["kind"] == "signal"),
                ),
            )
        return ack

    def probe(self, query):
        check_probe(query)
        with self.lock:
            last = self.latest(query["run"])
            if not last:
                raise Conflict("unknown run")
            return challenge_response(query, last)

    def inbox(self, include_resolved=False):
        with self.lock:
            rows = self.db.execute(
                """
               SELECT body,ack,outcome,reviewed FROM events LEFT JOIN reviews USING(id)
               WHERE needs_review AND (? OR outcome IS NULL) ORDER BY received,run,seq
            """,
                (int(include_resolved),),
            )
            return [
                dict(event=decode(body), receipt=decode(ack), outcome=outcome, reviewed=at)
                for body, ack, outcome, at in rows
            ]

    def resolve(self, receipt, outcome):
        if outcome not in ("mitigated", "withdrawn", "no_change"):
            raise Invalid("outcome")
        with self.lock, self.db:
            cur = self.db.execute(
                """
                INSERT OR IGNORE INTO reviews SELECT id,?,? FROM events
                WHERE id=? AND needs_review
            """,
                (outcome, now(), receipt),
            )
            if cur.rowcount != 1:
                raise Conflict("unknown or already reviewed")

    def purge(self, days):
        """Delete whole inactive runs, retaining no orphaned suffix."""
        if not 1 <= days <= 30:
            raise Invalid("days")
        cutoff = (datetime.now(UTC) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        with self.lock, self.db:
            return self.db.execute(
                """
                DELETE FROM events WHERE run IN
                (SELECT run FROM events GROUP BY run HAVING MAX(received) < ?)
            """,
                (cutoff,),
            ).rowcount


class Outbox(Database):
    """Persist first. Retry in run order with the original idempotency key."""

    def __init__(self, path):
        super().__init__(path)
        self.db.execute("""
            CREATE TABLE IF NOT EXISTS outbox (
              run TEXT, seq INTEGER, body BLOB NOT NULL, ack BLOB, PRIMARY KEY(run,seq)
            )""")

    def stage(self, event):
        validate(event)
        with self.lock, self.db:
            self.db.execute(
                "INSERT INTO outbox VALUES(?,?,?,NULL)", (event["run"], event["seq"], encode(event))
            )

    def deliver(self, beacon, run=None):
        with self.lock:
            rows = self.db.execute(
                """
                SELECT body FROM outbox WHERE ack IS NULL AND (? IS NULL OR run=?)
                ORDER BY run,seq
            """,
                (run, run),
            ).fetchall()
            receipts = []
            for (body,) in rows:
                event = decode(body)
                reply = check_receipt(event, beacon.accept(decode(body)))
                with self.db:
                    self.db.execute(
                        "UPDATE outbox SET ack=? WHERE run=? AND seq=?",
                        (encode(reply), event["run"], event["seq"]),
                    )
                receipts.append(reply)
            return receipts

    def history(self, run=None):
        with self.lock:
            return [
                dict(event=decode(data), receipt=decode(ack) if ack else None)
                for data, ack in self.db.execute(
                    "SELECT body,ack FROM outbox WHERE ? IS NULL OR run=? ORDER BY run,seq",
                    (run, run),
                )
            ]

    def purge(self, days):
        if not 1 <= days <= 30:
            raise Invalid("days")
        cutoff = (datetime.now(UTC) - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        with self.lock, self.db:
            return self.db.execute(
                """
                DELETE FROM outbox WHERE run IN (SELECT run FROM outbox GROUP BY run
                HAVING COUNT(ack)=COUNT(*) AND MAX(json_extract(CAST(ack AS TEXT),'$.received_at')) < ?)
            """,
                (cutoff,),
            ).rowcount
