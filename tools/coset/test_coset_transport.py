"""Local-only checks. Neither Guardian nor a real kubectl is contacted."""
import contextlib
import io
import os
from pathlib import Path
import select
import signal
import subprocess
import sys
import unittest
from unittest.mock import patch

if __package__:
    from . import coset_transport as transport
else:
    import coset_transport as transport


_FORWARD = """
import os, socket, time
server = socket.socket()
server.bind(('127.0.0.1', 0))
server.listen()
print(f'Forwarding from 127.0.0.1:{server.getsockname()[1]} -> 2222', flush=True)
stream, _ = server.accept()
stream.sendall(f'{os.getpid()}\\n'.encode())
print('Handling connection' + ' ' * 100000, flush=True)
while data := stream.recv(65536):
    stream.sendall(data)
time.sleep(10)  # Proxy should terminate us on hangup.
"""


class TransportTest(unittest.TestCase):
    def test_key(self):
        with patch.object(subprocess, "check_output",
                          return_value=b"startup\nssh-ed25519 first comment\nssh-ed25519 next") as logs:
            with contextlib.redirect_stdout(io.StringIO()) as result:
                transport._key("small")
            self.assertEqual(result.getvalue(), "coset-small ssh-ed25519 first\n")
            self.assertIn("deploy/coset-small", logs.call_args.args[0])
            logs.return_value = b"no key"
            with self.assertRaises(SystemExit):
                transport._key("worker")

    def test_proxy(self):
        script = ("import sys; sys.path.insert(0, '.'); import coset_transport as t; "
                  f"t._KUBE=[t.sys.executable, '-c', {_FORWARD!r}]; t._proxy('worker')")
        for event in ("eof", "hup"):
            with self.subTest(event=event), subprocess.Popen(
                [sys.executable, "-B", "-c", script], cwd=Path(__file__).parent,
                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            ) as proc:
                try:
                    self.assertTrue(select.select([proc.stdout], [], [], 4)[0])
                    received = proc.stdout.readline()
                    if not received:
                        self.fail(proc.stderr.read().decode())
                    pid = int(received)
                    self.assertTrue(select.select([proc.stderr], [], [], 1)[0])
                    self.assertEqual(proc.stderr.read(1), b"")
                    payload = os.urandom(2048)
                    proc.stdin.write(payload)
                    proc.stdin.flush()
                    self.assertTrue(select.select([proc.stdout], [], [], 4)[0])
                    self.assertEqual(proc.stdout.read(len(payload)), payload)
                    if event == "eof":
                        proc.stdin.close()
                    else:
                        proc.send_signal(signal.SIGHUP)
                    proc.wait(timeout=5)
                    with self.assertRaises(ProcessLookupError):
                        os.kill(pid, 0)
                finally:
                    if proc.poll() is None:
                        proc.terminate()


if __name__ == "__main__":
    unittest.main()
