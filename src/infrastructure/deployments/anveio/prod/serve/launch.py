"""Guardian pod entry point. Only the operator can reach the measurements socket."""
import asyncio
import signal
import sys
from pathlib import Path
import h11
from server import Exchange, Failure, load
from telemetry import Telemetry


async def run(mode):
    if mode not in ('native','weighted'):
        raise ValueError("Unknown controller")
    meter = Telemetry()
    api = load(Path('/kit/model.gguf'),baseline=mode=='native',edge=True,meter=meter)
    stop = asyncio.Event()
    loop = asyncio.get_running_loop()
    for sig in (signal.SIGTERM,signal.SIGINT):
        loop.add_signal_handler(sig,stop.set)

    async def status(reader,writer):
        try:
            async with asyncio.timeout(3):
                x = Exchange(reader,writer)
                req,_ = await x.request()
                if req.method == b'GET' and req.target == b'/telemetry':
                    await x.reply(200,dict(controller=mode,**meter.snapshot()))
                else:
                    await x.reply(404,{'error':'not found'})
        except (OSError,h11.ProtocolError,TimeoutError,ValueError,Failure):
            pass
        finally:
            writer.close()

    async def sample():
        while True:
            meter.sample()
            api.device.expire(api.device.clock())
            await asyncio.sleep(5)

    sampler = asyncio.create_task(sample())
    try:
        async with await asyncio.start_server(status,'127.0.0.1',9090,limit=16384):
            async with await asyncio.start_server(api.accept,'0.0.0.0',8080,limit=32768,backlog=32):
                await stop.wait()
    finally:
        sampler.cancel()
        await asyncio.gather(sampler, return_exceptions=True)
        await api.close()


if __name__ == '__main__':
    asyncio.run(run(sys.argv[1]))
