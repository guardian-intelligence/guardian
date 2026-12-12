"""Local conformance checks. Instrumented stub only in this test module."""
import asyncio
from pathlib import Path
import time
from unittest import IsolatedAsyncioTestCase
import unittest

from controller import Controller
from dispatch import Device
from server import API
from wire import call, chat, answer, connect, request

IP = '192.0.2.10'
ROOT = Path(__file__).resolve().parent


class Fake:
    def __init__(self):
        self.created = self.closed = self.tokenized = self.steps = 0

    def tokenize(self,messages):
        self.tokenized += 1
        text = messages[-1]['content']
        if len(text) > 512:
            raise ValueError('overflow')
        return list(text)

    def new(self,tokens):
        self.created += 1
        engine = self
        class Session:
            def step(self):
                engine.steps += 1
                time.sleep(.005)
                if tokens[0] == '!':
                    raise ValueError('private error text')
                return 1,tokens[0],tokens[0]=='~'
            def close(self):
                engine.closed += 1
        return Session()

    def close(self):
        pass


class Tests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.clock = 10.
        self.fake = Fake()
        self.api = API(Device(self.fake,Controller((ROOT/'normal.weights').read_bytes()),
                              clock=lambda: self.clock))
        self.d = self.api.device

    async def asyncTearDown(self):
        await self.api.close()
        self.assertEqual(self.fake.created,self.fake.closed)

    async def test_discovery(self):
        for path in ('/v1/models','/models','/health'):
            status,_,o = await call(self.api,IP,path=path)
            self.assertEqual(status,200)
            if path == '/models':
                self.assertEqual(o['data'][0]['schema_version'],'2.4')
                self.assertFalse(o['data'][0]['is_ready'])
        self.assertEqual(self.fake.created,0)

    async def test_reject_before_inference(self):
        for body,code in [(b'{"model":1,"model":2}',400),(b'{'*17000,413),
                          (chat('p',temperature=1),400),(chat('p',max_tokens=True),400),
                          (chat('p',max_tokens=0),400),(chat('p',max_tokens=65),400),
                          (chat('p',max_tokens=2**100),400),(chat('p',stream=1),400),
                          (chat('p',stop='q'),400),(chat('a'*513),400),
                          (chat('a'*500,max_tokens=13),400),(chat('p',n=2),400),
                          (chat('p',max_tokens=1,max_completion_tokens=2),400),
                          (dict(chat(),model='other'),404),(b'{"messages":[NaN]}',400)]:
            status,_,d = await call(self.api,IP,body)
            self.assertEqual(status,code)
            self.assertIn('error',d)
        self.assertEqual((self.fake.created,self.d.total),(0,(0,0)))

    async def test_prompt_and_decode_combined(self):
        body = chat('~' * 448,max_tokens=64)
        code,_,payload = await call(self.api,IP,body)
        self.assertEqual((code,answer(payload)[1]),(200,'stop'))
        self.assertEqual(self.d.total,(1,512))
        self.assertEqual((await call(self.api,IP,chat('a',max_tokens=1)))[0],429)
        self.assertEqual((self.fake.created,self.fake.tokenized),(1,1))

    async def test_aggregate_token_budget(self):
        for i in range(4):
            self.assertEqual((await call(self.api,'192.0.2.'+str(i+1),chat('~'*448,max_tokens=64)))[0],200)
        self.assertEqual(self.d.total,(4,2048))
        self.assertEqual((await call(self.api,IP,chat('a')))[0],429)
        self.assertEqual(len(self.d.peers),4)

    async def test_global_bound_does_not_evict(self):
        for i in range(20):
            status,*_ = await call(self.api,'198.51.100.'+str(i+1),chat('a',max_tokens=1))
            self.assertEqual(status,200 if i<16 else 429)
        self.assertEqual(len(self.d.peers),16)
        self.assertEqual(self.fake.created,16)

    async def test_same_peer_race_and_window_reset(self):
        body = chat('a',max_tokens=1)
        for _ in range(3):
            self.assertEqual((await call(self.api,IP,body))[0],200)
        responses = await asyncio.gather(call(self.api,IP,body),
                         call(self.api,'::ffff:'+IP,body,extra='X-Forwarded-For: 192.0.2.201\r\n'))
        self.assertEqual(sorted(r[0] for r in responses),[200,429])
        self.assertEqual(self.fake.created,4)
        self.assertEqual(self.d.total,(4,8))
        self.clock = 60
        self.assertEqual((await call(self.api,IP,body))[0],200)
        self.assertEqual(self.d.total,(1,2))

    async def test_two_lanes_third_denied(self):
        a,b,c = '192.0.2.1','192.0.2.2','192.0.2.3'
        x = asyncio.create_task(call(self.api,a,chat('x',max_tokens=12,stream=True)))
        y = asyncio.create_task(call(self.api,b,chat('y',max_completion_tokens=12)))
        async with asyncio.timeout(2):
            while not all(self.d.lanes):
                await asyncio.sleep(.001)
        for peer in [a,c]:
            code,h,e = await call(self.api,peer,chat('z'))
            self.assertEqual((code,h['Retry-After'],e['error']['code']),(429,'1','capacity_exceeded'))
        for res,letter in zip(await asyncio.gather(x,y),'xy'):
            text,finish,usage = answer(res[2])
            self.assertEqual((res[0],text,finish,usage['total_tokens']),(200,letter*12,'length',13))

    async def test_disconnect(self):
        reader,writer,task = await connect(self.api,IP)
        writer.write(request(chat('x',stream=True,max_tokens=64)))
        await writer.drain()
        await asyncio.wait_for(reader.readuntil(b'data: '),5)
        writer.close()
        await writer.wait_closed()
        await task
        async with asyncio.timeout(2):
            while any(self.d.lanes):
                await asyncio.sleep(.001)
        self.assertLess(self.fake.steps,64)
        self.assertEqual(self.d.total,(1,65))
        self.assertEqual(self.fake.closed,1)
        self.assertEqual((await call(self.api,IP,chat('b',max_tokens=1)))[0],200)

    async def test_failure_isolated(self):
        code,_,d = await call(self.api,IP,chat('!secret',stream=True))
        self.assertEqual(code,500)
        self.assertNotIn('private',str(d))
        status,_,d = await call(self.api,IP,chat('z',max_tokens=2))
        self.assertEqual((status,answer(d)[0]),(200,'zz'))

    async def test_altered_weight_rejected(self):
        raw = bytearray((ROOT/'normal.weights').read_bytes())
        raw[32] ^= 1
        with self.assertRaises(ValueError):
            Controller(raw)


class RuntimeTests(unittest.TestCase):
    def test_all_16900_turn_inputs(self):
        for name in ['normal','strict']:
            c = Controller((ROOT/(name+'.weights')).read_bytes())
            for a in range(65):
                for b in range(65):
                    for prefer in (0,1):
                        y,r = c(*([0]*9),a,b,prefer)
                        ga = int(a>0 and (not b or not prefer))
                        gb = int(b>0 and (not a or prefer))
                        self.assertEqual(y[5:9],[ga,gb,ga*int(a==1),gb*int(b==1)])
                        self.assertEqual(r[4:7],[a-ga,b-gb,ga])


if __name__ == '__main__':
    unittest.main(verbosity=2)
