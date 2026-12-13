"""Discovery and bounded probing tests without public requests."""
import json
import socket
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

import discovery
import smoke


class Public(TestCase):
    def request(self, path, method="GET"):
        client, remote = socket.socketpair()
        with client,remote:
            client.settimeout(2)
            client.sendall(f"{method} {path} HTTP/1.1\r\nHost: anveio.com\r\n\r\n".encode())
            discovery.Handler(remote, ("127.0.0.1",0),
                              SimpleNamespace(report=b'{"status":"starting"}'))
            remote.shutdown(socket.SHUT_WR)
            headers, body = client.makefile('rb').read().split(b'\r\n\r\n',1)
            self.assertIn(b'Cache-Control: no-store',headers)
            return int(headers.split()[1]), body

    def test_fixed_paths(self):
        with patch.object(smoke,'check') as check:
            self.assertEqual(self.request('/inference-terms','HEAD'), (200,b''))
            self.assertIn(b'https://anveio.com/inference-privacy',self.request('/inference-terms')[1])
            self.assertIn(b'shovon@anveio.com',self.request('/inference-privacy')[1])
            self.assertEqual(self.request('/telemetry')[0],404)
            self.assertEqual(self.request('/../smoke.py')[0],404)
            self.assertEqual(self.request('/inference-check?force=1')[0],200)
            check.assert_not_called()
        entry = json.loads(self.request('/models')[1])['data'][0]
        self.assertEqual((entry['id'],entry['is_ready'],entry['is_free']),('coset/qwen3-4b',False,True))

    def test_independent_bounded_probe(self):
        reports = []
        def publish(raw):
            reports.append(json.loads(raw))
        def ready(base):
            if 'baseline' not in base:
                raise TimeoutError
        with patch.object(smoke,'available',side_effect=ready) as seen, patch.object(
                smoke,'check',return_value=('Paris','stop',{})) as run:
            discovery.probe(publish,lambda n:None,3)
        self.assertEqual((seen.call_count,run.call_count),(4,2))
        self.assertEqual(reports[-1]['endpoints'],dict(weighted='probe_unavailable',baseline='passed'))
        self.assertIsNone(reports[-1]['json_and_stream_match_across_hosts'])
        with patch.object(smoke,'available'), patch.object(smoke,'check',side_effect=ValueError) as run:
            discovery.probe(publish,lambda n:None,3)
        self.assertEqual(run.call_count,2)
        self.assertEqual(reports[-1]['endpoints'],dict(weighted='failed',baseline='failed'))

    def test_real_parsers(self):
        replies = []
        usage = dict(prompt_tokens=27,completion_tokens=5,total_tokens=32)
        common = dict(model='coset/qwen3-4b',id='fixed')
        item = dict(**common,choices=[dict(message=dict(content='Hello, world!'),finish_reason='stop')],usage=usage)
        chunks = [dict(**common,choices=[dict(delta=dict(content='Hello, world!'),finish_reason=None)]),
                  dict(**common,choices=[dict(delta={},finish_reason='stop')]),
                  dict(**common,choices=[],usage=usage)]
        stream = b''.join(b'data: '+json.dumps(c).encode()+b'\n\n' for c in chunks)
        def send(cmd, input, capture_output, timeout):
            url = cmd[-1]
            body = discovery.DOCUMENTS['/models'][1]
            if input:
                self.assertIn(url,[a+'/chat/completions' for a in discovery.ARMS.values()])
                payload = json.loads(input)
                self.assertEqual(payload['max_tokens'],8)
                body = stream+b'data: [DONE]\n\n' if payload['stream'] else json.dumps(item).encode()
            return SimpleNamespace(stdout=body+b'\n200',returncode=0)
        with patch.object(smoke.subprocess,'run',side_effect=send):
            discovery.probe(replies.append)
        self.assertTrue(json.loads(replies[-1])['json_and_stream_match_across_hosts'])
        with patch.object(smoke,'fetch',return_value=stream):
            with self.assertRaises(smoke.ProbeError):
                smoke.check(discovery.ARMS['weighted'],True)

    def test_only_failure_categories_escape(self):
        reports = []
        for rc,label in [(0,'http_503'),(6,'dns'),(28,'timeout'),(60,'tls')]:
            error = SimpleNamespace(stdout=b'private detail\n503',returncode=rc)
            with patch.object(smoke.subprocess,'run',return_value=error):
                discovery.probe(reports.append,attempts=1)
            self.assertNotIn(b'private detail',reports[-1])
            self.assertEqual(json.loads(reports[-1])['probe_errors']['weighted'],label)
        with self.assertRaises(ValueError):
            smoke.fetch('https://example.invalid/models')
