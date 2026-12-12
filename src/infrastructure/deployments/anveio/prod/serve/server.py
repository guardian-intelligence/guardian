"""OpenAI text transport and trusted effects adapter."""
import asyncio
import json
import secrets
import time
from http import HTTPStatus
from pathlib import Path

import h11
from catalog import models, provider_models, MODEL
from controller import Controller, reference
from dispatch import Device, Failure, canonical
import image

MAX_BODY = 16_384
MAX_HEADERS = 8192
MAX_CONNECTIONS = 32
BAD = 'invalid_request_error'


def require(ok, message='Invalid request.'):
    if not ok:
        raise Failure(400,BAD,message)


def unique(pairs):
    d = dict(pairs)
    require(len(pairs) == len(d),'Duplicate JSON field.')
    return d


def invalid_number(_):
    raise ValueError('Invalid number')


def parse(body):
    try:
        obj = json.loads(body.decode('utf-8'), object_pairs_hook=unique, parse_constant=invalid_number)
    except (ValueError, RecursionError):
        raise Failure(400,BAD,'Invalid JSON.') from None
    allowed = {'model','messages','stream','stream_options','temperature','max_tokens',
               'max_completion_tokens','n'}
    require(isinstance(obj,dict) and not obj.keys()-allowed,'Unsupported request fields.')
    if obj.get('model') != MODEL:
        raise Failure(404,'model_not_found','Unknown model.')
    require(type(obj.get('temperature',0)) in (int,float) and obj.get('temperature',0) == 0,
            'Only temperature 0 is supported.')
    require(type(obj.get('n',1)) is int and obj.get('n',1) == 1,'Only one completion is supported.')
    stream = obj.get('stream',False)
    require(type(stream) is bool,'stream must be boolean.')
    if 'stream_options' in obj:
        opts = obj['stream_options']
        require(stream and isinstance(opts,dict) and not opts.keys()-{'include_usage'} and
                type(opts.get('include_usage',True)) is bool, 'Invalid stream options.')
    require(not ('max_tokens' in obj and 'max_completion_tokens' in obj),'Choose one token limit.')
    limit = obj.get('max_tokens', obj.get('max_completion_tokens',32))
    require(type(limit) is int and 0 <= limit <= 4096,'Invalid token limit.')
    msgs = obj.get('messages')
    require(isinstance(msgs,list) and 1 <= len(msgs) <= 24,'Expected 1 to 24 text messages.')
    for m in msgs:
        require(isinstance(m,dict) and set(m) == {'role','content'} and
                m['role'] in ('user','assistant','system') and isinstance(m['content'],str)
                and '\x00' not in m['content'], 'Invalid text message.')
        try:
            m['content'].encode()
        except UnicodeError:
            raise Failure(400,BAD,'Invalid Unicode.') from None
    return msgs,limit,stream


def encode(d):
    return json.dumps(d,ensure_ascii=False,separators=(',',':')).encode()


def error(e):
    kind = 'rate_limit_error' if e.status == 429 else ('server_error' if e.status >= 500 else BAD)
    return {'error':{'message':str(e),'type':kind,'param':None,'code':e.code}}


class Exchange:
    def __init__(self, reader, writer):
        self.conn = h11.Connection(h11.SERVER, max_incomplete_event_size=MAX_HEADERS)
        self.reader,self.writer,self.sent = reader,writer,False

    async def request(self):
        req,buf,wire = None,bytearray(),0
        while True:
            event = self.conn.next_event()
            if event is h11.NEED_DATA:
                data = await self.reader.read(4096)
                if not data:
                    raise ConnectionError()
                wire += len(data)
                if wire > MAX_HEADERS+MAX_BODY+4096:
                    raise Failure(413,'request_too_large','Request too large.')
                self.conn.receive_data(data)
            elif isinstance(event,h11.Request):
                req = event
                headers = dict(req.headers)
                if len(req.target) + sum(len(k)+len(v)+4 for k,v in req.headers) > MAX_HEADERS:
                    raise Failure(431,'headers_too_large','Headers too large.')
                if int(headers.get(b'content-length',b'0')) > MAX_BODY:
                    raise Failure(413,'request_too_large','Body too large.')
                if b'content-encoding' in headers:
                    raise Failure(415,'unsupported_media_type','Compression is disabled.')
                if b'expect' in headers:
                    raise Failure(417,'expectation_failed','Unsupported expectation.')
            elif isinstance(event,h11.Data):
                if len(buf)+len(event.data) > MAX_BODY:
                    raise Failure(413,'request_too_large','Body too large.')
                buf.extend(event.data)
            elif isinstance(event,h11.EndOfMessage):
                return req,buf
            else:
                raise ConnectionError()

    def start(self,status,content,extra=()):
        headers=[('Content-Type',content), ('Cache-Control','no-store'),('Connection','close'),
                 ('X-Content-Type-Options','nosniff'),*extra]
        self.writer.write(self.conn.send(h11.Response(status_code=status,headers=headers,
                          reason=HTTPStatus(status).phrase.encode())))
        self.sent = True

    async def write(self,body,final=False):
        self.writer.write(self.conn.send(h11.Data(data=body)))
        if final:
            self.writer.write(self.conn.send(h11.EndOfMessage()))
        await asyncio.wait_for(self.writer.drain(),5)

    async def reply(self,status,obj,retry=0):
        body = encode(obj)
        extra = [('Content-Length',str(len(body)))]
        if retry:
            extra.append(('Retry-After',str(retry)))
        self.start(status,'application/json',extra)
        await self.write(body,True)

    async def event(self,obj):
        await self.write(b'data: '+encode(obj)+b'\n\n')

    async def complete(self, job, stream):
        base = dict(id='chatcmpl-'+secrets.token_hex(12),model=MODEL,created=int(time.time()),
                    object='chat.completion.chunk' if stream else 'chat.completion')
        def chunk(delta, end=None):
            return dict(**base,choices=[dict(index=0,delta=delta,finish_reason=end)])
        parts = []
        while True:
            step = await job.output.get()
            if isinstance(step, Failure):
                if self.sent:
                    await self.event(error(step))
                    await self.write(b'data: [DONE]\n\n',True)
                raise step
            piece,finish,n = step
            if stream:
                if not self.sent:
                    self.start(200,'text/event-stream; charset=utf-8',[('X-Accel-Buffering','no')])
                    await self.event(chunk({'role':'assistant','content':''}))
                if piece:
                    await self.event(chunk({'content':piece}))
            else:
                parts.append(piece)
            if finish:
                break
        usage = dict(prompt_tokens=job.prompt_tokens,completion_tokens=n,total_tokens=job.prompt_tokens+n)
        if stream:
            await self.event(chunk({},finish))
            await self.event(dict(**base,choices=[],usage=usage))
            await self.write(b'data: [DONE]\n\n',True)
        else:
            answer = dict(role='assistant',content=''.join(parts))
            choice = dict(index=0,message=answer,finish_reason=finish)
            await self.reply(200,dict(**base,choices=[choice],usage=usage))

    async def chat(self, api, peer, body):
        device = api.device
        messages,limit,stream = parse(body)
        job = await device.submit(peer,messages,limit)
        try:
            await self.complete(job,stream)
            if api.meter:
                api.meter.completed(job.prompt_tokens,job.emitted)
        finally:
            job.cancelled = True

    async def route(self, api, peer):
        device = api.device
        try:
            req,body = await asyncio.wait_for(self.request(),5)
        except TimeoutError:
            raise Failure(408,'request_timeout','Request timed out.') from None
        path = req.target.split(b'?',1)[0]
        if req.method == b'GET' and path == b'/health':
            status = 503 if device.runner.done() or device.stopping else 200
            return await self.reply(status,{'status':'ok' if status == 200 else 'unavailable'})
        if api.baseline:
            if not path.startswith(b'/baseline/v1/'):
                raise Failure(404,'not_found','Unknown endpoint.')
            path = path[len(b'/baseline'):]
        if req.method == b'GET':
            if path == b'/v1/models':
                return await self.reply(200,models())
            if path == b'/models':
                return await self.reply(200,provider_models())
            if path == b'/inference-privacy':
                self.start(200,'text/plain; charset=utf-8')
                return await self.write(Path(__file__).with_name('privacy.txt').read_bytes(),True)
            if path == b'/v1/health':
                status = 503 if device.runner.done() or device.stopping else 200
                return await self.reply(status,{'status':'ok' if status == 200 else 'unavailable'})
        if req.method != b'POST' or path not in (b'/chat/completions',b'/v1/chat/completions'):
            raise Failure(404,'not_found','Unknown endpoint.')
        types = [v.split(b';',1)[0].strip().lower() for k,v in req.headers if k == b'content-type']
        if types != [b'application/json']:
            raise Failure(415,'unsupported_media_type','Expected application/json.')
        if api.edge:
            # Restricted ingress verifies the edge and overwrites both headers.
            sources = [v for k,v in req.headers if k == b'x-guardian-client-ip-source']
            peers = [v for k,v in req.headers if k == b'x-guardian-client-ip']
            try:
                if sources != [b'cloudflare'] or len(peers) != 1 or b'%' in peers[0]:
                    raise ValueError()
                peer = peers[0].decode('ascii')
                canonical(peer)
            except ValueError:
                raise Failure(403,'unverified_peer','Verified ingress required.') from None
        # One request per connection. Peer shutdown stops future turns.
        reply = asyncio.create_task(self.chat(api,peer,body))
        disconnect = asyncio.create_task(self.reader.read(1))
        try:
            done,_ = await asyncio.wait([reply,disconnect],return_when=asyncio.FIRST_COMPLETED)
            if reply in done:
                await reply
        finally:
            reply.cancel()
            disconnect.cancel()
            await asyncio.gather(reply,disconnect,return_exceptions=True)


class API:
    def __init__(self, device, *, edge=False, baseline=False, meter=None):
        self.edge, self.baseline, self.meter = edge,baseline,meter
        self.device, self.active = device, set()

    async def accept(self, reader, writer):
        # Local mode uses the socket. Production requires authenticated ingress metadata.
        peer = writer.get_extra_info('peername')[0]
        await self.exchange(reader,writer,peer)

    async def exchange(self,reader,writer,peer):
        task = asyncio.current_task()
        if len(self.active) >= MAX_CONNECTIONS:
            writer.close()
            return
        self.active.add(task)
        x = Exchange(reader,writer)
        try:
            try:
                async with asyncio.timeout(120):
                    await x.route(self,peer)
            except Failure as e:
                if not x.sent:
                    await x.reply(e.status,error(e),e.retry)
                    # An early size rejection can race an in-flight upload.
                    # Finish the response first, then allow a bounded drain.
                    if e.status == 413 and writer.can_write_eof():
                        writer.write_eof()
                        async with asyncio.timeout(.2):
                            remaining = 2 * MAX_BODY
                            while remaining > 0:
                                data = await reader.read(min(4096,remaining))
                                if not data:
                                    break
                                remaining -= len(data)
            except h11.RemoteProtocolError:
                if not x.sent:
                    await x.reply(400,error(Failure(400,BAD,'Malformed HTTP request.')))
            except (ConnectionError,TimeoutError):
                pass
            except Exception:
                if not x.sent:
                    await x.reply(500,error(Failure(500,'internal_error','Request failed.')))
        except (OSError,h11.ProtocolError,TimeoutError):
            pass
        finally:
            self.active.discard(task)
            writer.close()

    async def close(self):
        tasks = list(self.active)
        for t in tasks:
            t.cancel()
        await asyncio.gather(*tasks,return_exceptions=True)
        await self.device.close()


def load(path, *, baseline=False, edge=False, meter=None, **opts):
    from backend import LocalModel
    policy = Controller(image.read(path))
    device = Device(LocalModel(path),reference if baseline else policy,**opts)
    return API(device,edge=edge,baseline=baseline,meter=meter)
