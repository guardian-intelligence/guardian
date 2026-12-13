"""Operator canary. Send only the fixed synthetic test, never customer data."""
import json
import subprocess
import time

from catalog import MODEL
from wire import answer

ORIGIN = "https://anveio.com"
BASES = (ORIGIN + '/v1', ORIGIN + '/baseline/v1')
ROUTES = {ORIGIN+'/models'} | {b+p for b in BASES for p in ('/models','/chat/completions')}


class ProbeError(Exception):
    """Only expose a bounded failure category. Never publish external content."""


def fetch(url, payload=None):
    # Use the same pinned-image curl transport as the worker installer.
    if url not in ROUTES:
        raise ValueError("Unknown pilot route")
    limit = 90 if payload is not None else 8
    cmd = ["curl", "--disable", "--silent", "--show-error", "--proto", "=https",
           "--user-agent", "Anveio-Readiness/1.0 (+https://anveio.com/inference-terms)",
           "--connect-timeout", "5", "--max-time", str(limit), "--max-filesize", "65536",
           "--write-out", "\\n%{response_code}", "--header", "Accept: application/json"]
    data = None
    if payload is not None:
        data = json.dumps(payload).encode()
        cmd.extend(["--header", "Content-Type: application/json", "--data-binary", "@-"])
        if payload["stream"]:
            cmd[cmd.index("Accept: application/json")] = "Accept: text/event-stream"
    try:
        proc = subprocess.run([*cmd,url],input=data,capture_output=True,timeout=limit+2)
    except (OSError,subprocess.TimeoutExpired) as e:
        raise ProbeError("transport") from e
    if proc.returncode:
        raise ProbeError({6:"dns",7:"connect",28:"timeout",35:"tls",60:"tls",
                          63:"oversize"}.get(proc.returncode,"transport"))
    body, _, status = proc.stdout.rpartition(b'\n')
    if status != b'200':
        code = status.decode('ascii') if len(status)==3 and status.isdigit() else 'invalid'
        raise ProbeError('http_' + code)
    return body


def available(base):
    if json.loads(fetch(base+'/models'))['data'][0]['id'] != MODEL:
        raise ProbeError('wrong_model')


def check(base, streaming):
    payload = dict(model=MODEL, messages=[dict(role='user',content='Reply with exactly: Hello, world!')],
                   temperature=0, max_tokens=8,stream=streaming)
    started = time.monotonic()
    data = fetch(base+'/chat/completions',payload)
    if streaming:
        lines = [line[6:] for line in data.splitlines() if line.startswith(b'data: ')]
        if not lines or lines.pop() != b'[DONE]':
            raise ProbeError('stream_end')
        chunks = [json.loads(line) for line in lines]
        if not chunks or any(item.get('model') != MODEL for item in chunks):
            raise ProbeError('wrong_model')
        result = answer(chunks)
    else:
        item = json.loads(data)
        if item.get('model') != MODEL:
            raise ProbeError('wrong_model')
        result = answer(item)
    if result != ('Hello, world!','stop',dict(prompt_tokens=27,completion_tokens=5,total_tokens=32)):
        raise ProbeError('answer_or_usage')
    print(base, 'stream' if streaming else 'json', 'PASS', round(time.monotonic()-started,3), 's',flush=True)
    return result


def main():
    available(ORIGIN)
    for base in BASES:
        available(base)
    results = [check(base,stream) for stream in [False,True]
               for base in (BASES[::-1] if stream else BASES)]
    if any(r != results[0] for r in results):
        raise RuntimeError('Paired outputs or usage differ')


if __name__ == '__main__':
    main()
