# Offload Lean builds to Guardian

From the Coset root, prefix a command with `./guardian`. No commit or local
Lean install is required. With no arguments it runs `lake build`.

```sh
./guardian lake build
./guardian sh -ec 'lake build && lake env lean Audit.lean'
./guardian -C Frontier lake build
./guardian make -C Coset-Forget -j4 proof
./guardian -C work/Coset-Core lean Core.lean
./guardian --small lean --version
```

Use the default worker for expensive jobs. It has a shared limit of 16 CPUs
and 64 GiB on ash-worker0. Use `--small` explicitly for short checks on
ash-water, the control-plane node, with a shared limit of 3 CPUs and 8 GiB.
Both run Linux x86-64 with Lean 4.36.0, Lake, Python, Make and C++.
The command streams stdout and stderr, returns the remote exit code, and
never reruns a failed job locally. The default timeout is one hour. Use
`--timeout 7200` before the command for two hours. Standard input is reserved
for source transfer. Use `sh -ec '…'` for a pipeline or multiple steps.

## Inputs and outputs

Every run snapshots on-disk changes including untracked sources. The client
sends proof and helper files, Makefiles, lockfiles, small data formats and
math examples across the workspace so sibling imports keep working. The
exact filename rules are in `coset_snapshot.py`. The default selection skips
hidden files, symlinks, common credential names, build output, the math
archive, assets and ZIPs. Keep secrets out of source and data files.
Use `--include relative/path` repeatedly for additional trusted inputs.
A directory includes all eligible descendants. The optional offline
`tools/asset-work-context` CLI is put on PATH when present.

Use `-v` to see the target and compressed upload size. Repeat runs transfer
changed files and keep the remote project's `.lake` and `build` caches when
available. Use `--fresh` to discard the selected cache for a clean check.
Concurrent calls take separate work directories. Eight cache slots per
pool are shared among threads. Jobs may evict idle caches. All jobs within
a pool share a Unix identity, so run trusted code only.

The remote tree is disposable. No remote changes are written back to the
Mac. To keep a report, print it in the same invocation and redirect locally.

```sh
./guardian sh -ec 'lake build >&2 && lake env lean Audit.lean' > /tmp/coset-audit.txt
```

## Access

The client uses Python 3.11+, OpenSSH, and the existing
`platform-agent@guardian-mgmt` kubectl context. It opens a loopback-only
port forward, checks the pod's host key against Kubernetes logs, and uses
the dedicated key at `~/.config/coset/guardian`. No admin credential or SSH
agent forwarding is needed. The tunnel closes after two idle minutes.

The shared client lives in Guardian under `tools/coset/`. From the root of
a Lean workspace you can run that copy by absolute path, or install
`guardian`, `coset_transport.py`, `coset_worker.py` and `coset_snapshot.py`
in the workspace's `tools/` directory and symlink `guardian` at the root.
Keep the private key outside the checkout. The deployment and public key
are in `src/infrastructure/deployments/guardian/system/coset/`.

If the connection fails, check `kubectl --context=platform-agent@guardian-mgmt
-n coset-compute get pods -o wide`. Renew the read persona from Guardian
if necessary. A pod restart clears all caches. If a build is OOM-killed,
reduce parallelism or wait for other heavy work to finish.
