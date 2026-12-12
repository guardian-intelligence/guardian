"""Exercise real HTTP/1.1 bytes over connected, local sockets. No network listener."""
import asyncio
from http.client import HTTPResponse
from io import BytesIO
import json
import socket

from catalog import MODEL


def chat(text='What is the capital of France? One word.',**options):
    return dict(model=MODEL,messages=[dict(role='user',content=text)],**options)


class PeerWriter:
    """Test fixture only. A socket pair lacks IPs. Simulate the accepted socket metadata."""
    def __init__(self, writer, peer):
        self.writer, self.peer = writer,peer

    def get_extra_info(self,name):
        if name == 'peername':
            return (self.peer, 9999)
        return self.writer.get_extra_info(name)

    def __getattr__(self,key):
        return getattr(self.writer,key)


async def connect(api, peer):
    a,b = socket.socketpair()
    ra,wa = await asyncio.open_connection(sock=a)
    rb,wb = await asyncio.open_connection(sock=b)
    return ra,wa,asyncio.create_task(api.accept(rb,PeerWriter(wb,peer)))


def request(body, path=None, extra=''):
    method = 'GET' if body is None else 'POST'
    path = path or '/v1/chat/completions'
    buf = (b'' if body is None else body if isinstance(body,bytes)
           else json.dumps(body,separators=(',',':')).encode())
    return (f'{method} {path} HTTP/1.1\r\nHost: localhost\r\nContent-Type: application/json\r\n'
            f'{extra}Content-Length: {len(buf)}\r\n\r\n').encode() + buf


class Buffer:
    def __init__(self, raw):
        self.raw = raw

    def makefile(self,*args):
        return BytesIO(self.raw)


async def call(api, peer, body=None, path=None, extra=''):
    reader,writer,task = await connect(api,peer)
    try:
        writer.write(request(body,path,extra))
        await writer.drain()
        raw = await asyncio.wait_for(reader.read(),90)
        await task
    finally:
        writer.close()
        await writer.wait_closed()
    res = HTTPResponse(Buffer(raw))
    res.begin()
    payload = res.read().decode()
    if res.getheader('Content-Type','').startswith('text/event-stream'):
        lines = [s.removeprefix('data: ') for s in payload.split('\n\n') if s]
        if lines.pop() != '[DONE]':
            raise ValueError("Missing stream terminator")
        obj = [json.loads(line) for line in lines]
    else:
        obj = json.loads(payload)
    return res.status,dict(res.getheaders()),obj


def answer(payload):
    if isinstance(payload,list):
        if payload[-1]['choices'] != [] or len({c['id'] for c in payload}) != 1:
            raise ValueError("Invalid stream")
        choices = [c['choices'][0] for c in payload[:-1]]
        text = ''.join(c['delta'].get('content','') for c in choices)
        return text,choices[-1]['finish_reason'],payload[-1]['usage']
    c = payload['choices'][0]
    return c['message']['content'],c['finish_reason'],payload['usage']
