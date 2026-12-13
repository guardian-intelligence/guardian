"""Operator canary. Send only synthetic prompts specifically created for this test."""
import json
import time
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener

from catalog import MODEL
from wire import answer


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


urlopen = build_opener(ProxyHandler({}), NoRedirect()).open


def available(base):
    with urlopen(base + '/models',timeout=8) as r:
        if json.loads(r.read(8192))['data'][0]['id'] != MODEL:
            raise RuntimeError('Wrong model')


def check(base, streaming):
    payload = dict(model=MODEL, messages=[dict(role='user',
                   content='What is the capital of France? One word.')],
                   temperature=0, max_tokens=8,stream=streaming)
    started = time.monotonic()
    with urlopen(Request(base+'/chat/completions',json.dumps(payload).encode(),
                 {'Content-Type':'application/json'}), timeout=90) as r:
        if streaming:
            chunks = []
            for _ in range(96):
                line = r.readline(8192)
                if not line or len(line) >= 8192:
                    raise RuntimeError('Truncated stream')
                if line.strip() == b'data: [DONE]':
                    break
                if line.startswith(b'data: '):
                    chunks.append(json.loads(line[6:]))
            else:
                raise RuntimeError('No SSE terminator')
            if not chunks or any(item.get('model') != MODEL for item in chunks):
                raise RuntimeError('Incorrect stream model')
            result = answer(chunks)
        else:
            item = json.loads(r.read(32768))
            if item.get('model') != MODEL:
                raise RuntimeError('Incorrect model')
            result = answer(item)
    text,finish,usage = result
    if (text.strip() not in ('Paris','Paris.') or finish != 'stop' or not
            0 < usage['completion_tokens'] <= 8 or usage['prompt_tokens'] != 29 or
            usage['total_tokens'] != usage['prompt_tokens'] + usage['completion_tokens']):
        raise RuntimeError('Canary verification failed')
    print(base, 'stream' if streaming else 'json', 'PASS', round(time.monotonic()-started,3), 's')
    return result


def main():
    origin = 'https://anveio.com'
    with urlopen(origin+'/models',timeout=10) as r:
        if json.load(r)['data'][0]['id'] != MODEL:
            raise RuntimeError('Wrong provider feed')
    heads = [origin+'/v1',origin+'/baseline/v1']
    for base in heads:
        available(base)
    results = [check(base,stream) for stream in [False,True]
               for base in (heads[::-1] if stream else heads)]
    if any(r != results[0] for r in results):
        raise RuntimeError('Paired outputs or usage differ')


if __name__ == '__main__':
    main()
