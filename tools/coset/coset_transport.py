"""OpenSSH transport for the two Guardian Lean workers."""
import os
from pathlib import Path
import re
import select
import shlex
import signal
import socket
import subprocess
import sys
import threading

_DEPLOY = {"worker": "deploy/coset", "small": "deploy/coset-small"}
_KUBE = ["kubectl", "--context=platform-agent@guardian-mgmt", "-n", "coset-compute"]


def ssh_command(pool: str) -> list[str]:
    """Append one shlex.join(remote_argv) argument. Only cold connections run helpers."""
    if pool not in _DEPLOY:
        raise ValueError(f"unknown Guardian pool: {pool}")
    config = Path.home() / ".config" / "coset"
    helper = shlex.join([sys.executable, "-I", str(Path(__file__).resolve()), pool]).replace("%", "%%")
    return [
        "ssh", "-F", "/dev/null", "-T", "-p", "2222", "-i", str(config / "guardian"),
        "-oBatchMode=yes", "-oIdentitiesOnly=yes", "-oIdentityAgent=none",
        "-oControlMaster=auto", "-oControlPersist=120", "-S", str(config / f"mux-{pool}"),
        "-oConnectTimeout=35", "-oServerAliveInterval=20", "-oServerAliveCountMax=3",
        "-oStrictHostKeyChecking=yes", "-oHostKeyAlgorithms=ssh-ed25519",
        "-oUserKnownHostsFile=/dev/null", "-oGlobalKnownHostsFile=/dev/null",
        "-oCheckHostIP=no", f"-oHostKeyAlias=coset-{pool}",
        f"-oKnownHostsCommand={helper} key %I", f"-oProxyCommand={helper} proxy",
        "coset@127.0.0.1",
    ]


def _key(pool: str):
    cmd = [*_KUBE, "logs", _DEPLOY[pool], "-c", "worker"]
    logs = subprocess.check_output(cmd, timeout=25)
    for line in logs.splitlines():
        if line.startswith(b"ssh-ed25519 "):
            print(f"coset-{pool}", "ssh-ed25519", line.split()[1].decode("ascii"))
            return
    raise SystemExit(f"no Ed25519 host key in {_DEPLOY[pool]} worker logs")


def _send(sock):
    # Read the raw pipe so the daemon thread never holds stdin's buffered lock.
    try:
        while data := os.read(0, 65536):
            sock.sendall(data)
    except OSError:
        pass
    finally:
        try:
            sock.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass


def _proxy(pool: str):
    def stop(*_):
        raise SystemExit(1)

    for sig in (signal.SIGHUP, signal.SIGTERM, signal.SIGALRM):
        signal.signal(sig, stop)
    cmd = [*_KUBE, "port-forward", "--address=127.0.0.1", _DEPLOY[pool], ":2222"]
    proc = subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT)
    try:
        signal.alarm(30)
        for line in proc.stdout:
            match = re.match(rb"Forwarding from 127\.0\.0\.1:(\d+) -> 2222", line)
            if match:
                break
            sys.stderr.buffer.write(line)
        else:
            raise SystemExit("Guardian port-forward failed")
        with socket.create_connection(("127.0.0.1", int(match[1]))) as sock:
            signal.alarm(0)
            # Don't hold a caller's captured stderr open for the life of the master.
            with open(os.devnull, "wb") as null:
                os.dup2(null.fileno(), 2)
            threading.Thread(target=_send, args=(sock,), daemon=True).start()
            while True:
                ready, _, _ = select.select([sock, proc.stdout], [], [])
                if sock in ready:
                    data = sock.recv(65536)
                    if not data:
                        break
                    sys.stdout.buffer.write(data)
                    sys.stdout.buffer.flush()
                # Drain kubectl diagnostics so a full pipe cannot stall the tunnel.
                if proc.stdout in ready and not proc.stdout.read1(65536):
                    break
    finally:
        signal.alarm(0)
        signal.signal(signal.SIGHUP, signal.SIG_IGN)
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
        proc.terminate()
        try:
            proc.wait(timeout=3)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        proc.stdout.close()


if __name__ == "__main__":
    pool, action, *args = sys.argv[1:]
    if action == "proxy":
        _proxy(pool)
    elif action == "key" and args == ["HOSTNAME"]:
        _key(pool)
