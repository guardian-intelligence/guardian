"""Serialized accounting and a two-slot inference device. No pending inference queue."""
import asyncio
import ipaddress
import secrets
from hashlib import blake2b
import math
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, field

WINDOW = 60


class Failure(Exception):
    def __init__(self, status, code, message, retry=0):
        super().__init__(message)
        self.status, self.code, self.retry = status, code, retry


def canonical(address):
    ip = ipaddress.ip_address(address.split('%')[0])
    return (getattr(ip, 'ipv4_mapped', None) or ip).packed


@dataclass
class Job:
    peer: bytes
    tokens: list
    left: int
    prompt_tokens: int = field(init=False)
    emitted: int = 0
    session: object = None
    cancelled: bool = False
    output: asyncio.Queue = field(default_factory=lambda: asyncio.Queue(66))

    def __post_init__(self):
        self.prompt_tokens = len(self.tokens)


class Device:
    def __init__(self, model, controller, clock=time.monotonic, observe=None):
        self.model, self.controller, self.clock = model, controller, clock
        self.observe = observe  # Tests may capture numeric grants. Disabled in the server.
        self.pool = ThreadPoolExecutor(max_workers=1)
        self.lanes = [None,None]
        self.turn, self.window, self.peers, self.total = 0, None, {}, (0,0)
        self.salt = secrets.token_bytes(32)
        self.wake = asyncio.Event()
        self.stopping = False
        self.runner = asyncio.create_task(self._run())

    async def native(self, f, *args):
        return await asyncio.get_running_loop().run_in_executor(self.pool, f, *args)

    def expire(self, now):
        tick = int(now // WINDOW)
        if tick != self.window:
            self.window, self.peers, self.total = tick, {}, (0,0)
        return tick

    def _offer(self, peer, prompt, asked):
        now = self.clock()
        tick = self.expire(now)
        n, t = self.peers.get(peer, (0,0))
        gn, gt = self.total
        a,b = self.lanes
        same = any(j is not None and j.peer == peer for j in self.lanes)
        y, r = self.controller(n,gn,t,gt,prompt,asked,same,
                               a is not None,b is not None,0,0,self.turn)
        if sum(y[:5]) != 1:
            raise RuntimeError("Invalid controller action")
        if y[0]:
            raise Failure(400,'invalid_token_budget','Check output limit and total context length.')
        if y[1]:
            retry = max(1, math.ceil((tick+1)*WINDOW-now))
            raise Failure(429,'rate_limit_exceeded','Request or reserved token limit reached.',retry)
        if y[2] or self.stopping or self.runner.done():
            raise Failure(429,'capacity_exceeded','No slot available for this peer.',1)
        return y[4], r

    async def submit(self, address, messages, asked):
        peer = blake2b(canonical(address),key=self.salt,digest_size=16).digest()
        self._offer(peer, 0, asked)  # Cheap rejection before tokenization.
        try:
            tokens = await self.native(self.model.tokenize, messages)
        except ValueError:
            raise Failure(400,'context_length_exceeded','Prompt exceeds model context.') from None
        # No await from this second decision through the commit. A concurrent
        # arrival may have reserved the last turn during tokenization.
        slot,r = self._offer(peer, len(tokens), asked)
        job = Job(peer,tokens,r[7])
        if self.lanes[slot] is not None:
            raise RuntimeError("Occupied slot")
        self.peers[peer], self.total = (r[0],r[2]), (r[1],r[3])
        self.lanes[slot] = job
        self.wake.set()
        return job

    @staticmethod
    def _step(model, job):
        if job.session is None:
            job.session = model.new(job.tokens)
        return job.session.step()

    async def _retire(self, slot):
        job = self.lanes[slot]
        if job.session is not None:
            await self.native(job.session.close)
            job.session = None
        job.tokens.clear()
        self.lanes[slot] = None

    async def _run(self):
        while True:
            await self.wake.wait()
            self.wake.clear()
            while any(self.lanes):
                for i,j in enumerate(self.lanes):
                    if j and (j.cancelled or self.stopping):
                        await self._retire(i)
                left = [j.left if j else 0 for j in self.lanes]
                if not any(left):
                    break
                y,r = self.controller(*([0]*9),*left,self.turn)
                if sum(y[5:7]) != 1:
                    raise RuntimeError("Invalid grant")
                i = y[6]
                job = self.lanes[i]
                if job is None or job.left <= 0:
                    raise RuntimeError("Invalid lane")
                if job.cancelled:
                    continue
                self.turn = r[6]
                job.left = r[4+i]
                try:
                    token,piece,eos = await self.native(self._step,self.model,job)
                    job.emitted += 1
                    if self.observe:
                        self.observe(i,tuple(left),token)
                    finish = 'stop' if eos else ('length' if y[7+i] else None)
                    item = (piece,finish,job.emitted)
                except Exception:
                    finish = 'error'
                    item = Failure(500,'inference_error','Unable to complete inference.')
                if finish:
                    await self._retire(i)
                job.output.put_nowait(item)
            if self.stopping:
                return

    async def close(self):
        self.stopping = True
        self.wake.set()
        try:
            await self.runner
        finally:
            self.pool.shutdown(wait=True, cancel_futures=True)
            self.model.close()
