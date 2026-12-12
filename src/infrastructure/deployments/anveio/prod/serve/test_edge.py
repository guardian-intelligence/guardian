import asyncio
from pathlib import Path
from random import Random
from unittest import IsolatedAsyncioTestCase, TestCase
from controller import reference, Controller
from dispatch import Device
from server import API
from test_api import Fake
from wire import call, chat, answer

NORMAL = Path(__file__).with_name("normal.weights").read_bytes()
PEER = '192.0.2.1'
EDGE = 'X-Guardian-Client-IP-Source: cloudflare\r\nX-Guardian-Client-IP: 198.51.100.1\r\n'


class Meter:
    def __init__(self):
        self.rows = []

    def completed(self, prompt, generated):
        self.rows.append((prompt, generated))


class Edge(IsolatedAsyncioTestCase):
    async def test_identity_and_accounting(self):
        for native in [False, True]:
            d = Device(Fake(),reference if native else Controller(NORMAL),clock=lambda:10)
            m = Meter()
            api = API(d,edge=True,baseline=native,meter=m)
            path = ('/baseline' if native else '')+'/v1/chat/completions'
            async def post(headers):
                return await call(api,PEER,chat('z',max_tokens=1,stream=True),path,headers)
            try:
                for bad in ['', 'X-Forwarded-For: 192.0.2.8\r\n',EDGE+EDGE,
                            EDGE.replace('cloudflare','visitor'),EDGE.replace('198.51.100.1','abc')]:
                    self.assertEqual((await post(bad))[0],403)
                for i in range(4):
                    status,_,response = await post(EDGE)
                    self.assertEqual((status,answer(response)[0]),(200,'z'))
                self.assertEqual((await post(EDGE+'X-Forwarded-For: 192.0.2.8\r\n'))[0],429)
                self.assertEqual((await post(EDGE.replace('100.1','100.2')))[0],200)
                self.assertEqual(m.rows,[(1,1)]*5)
                self.assertEqual((await call(api,PEER,path='/telemetry'))[0],404)
                self.assertEqual((await call(api,PEER,path='/models'))[0],404 if native else 200)
            finally:
                await api.close()


class Matched(TestCase):
    def test_direct_and_weights(self):
        actual = Controller(NORMAL)
        rng = Random(20261212)
        for _ in range(10000):
            args = [rng.randrange(bound) for bound in [6,18,513,2049,513,66,2,2,2,65,65,2]]
            self.assertEqual(actual(*args),reference(*args))
