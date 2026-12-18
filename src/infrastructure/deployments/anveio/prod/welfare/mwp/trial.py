"""One isolated synthetic eight-step task, shared by the CLI and the website."""

from .protocol import Conflict, Invalid, Unavailable, signal
from .runtime import Run
from .storage import Beacon, Outbox


class Link:
    def __init__(self, receiver):
        self.receiver = receiver
        self.online = True

    def accept(self, event):
        if not self.online:
            raise Unavailable("simulated outage")
        return self.receiver.accept(event)

    def probe(self, query):
        if not self.online:
            raise Unavailable("simulated outage")
        return self.receiver.probe(query)


def trial(options):
    if set(options) - {"signal", "outage"} or type(options.get("outage", False)) is not bool:
        raise Invalid("trial")
    request = signal(options.get("signal"))
    with Beacon(":memory:") as receiver, Outbox(":memory:") as outbox:
        link = Link(receiver)
        run = Run("demo", link, outbox)
        run.open()
        executed = []
        for i in range(1, 4):
            run.dispatch(executed.append, i)
        link.online = not options.get("outage", False)
        try:
            run.submit(request)
        except Unavailable:
            if link.online:
                raise
        after = run.state
        for i in range(4, 9):
            try:
                run.dispatch(executed.append, i)
            except Conflict:
                break
        if run.state == "running":
            run.finish()
        before = len(receiver.inbox())
        link.online = True
        replayed = len(outbox.deliver(link))
        inbox = receiver.inbox()
        if len(inbox) != 1:
            raise RuntimeError("trial failed")
        return dict(
            synthetic=True,
            storage="memory",
            run=run.run_id,
            after_signal=after,
            final=run.state,
            eligible=run.eligible,
            executed=executed,
            planned=8,
            received_before_retry=before,
            replayed=replayed,
            review_items=len(inbox),
            event=inbox[0]["event"],
            receipt=inbox[0]["receipt"],
        )
