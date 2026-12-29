# Coset and F4 compute

Flux deploys two disposable Linux amd64 workspaces through guardian-system.
Use `f4 --help` on the Mac for job limits. Pick the default pool for compute
and reserve `--small` for short checks. The limits below cover **all**
concurrent work in a pool.

| Pool | Host | CPU limit | Memory limit | Scratch limit |
| --- | --- | ---: | ---: | ---: |
| worker | ash-worker0 | 16 | 64 GiB | 24 GiB |
| small | ash-water | 3 | 8 GiB | 8 GiB |

Both pools have Lean and a default Python with NumPy, SciPy, pandas,
SymPy, NetworkX, scikit-learn and DuckDB. No per-job install is needed.

```sh
f4 -j 4 -- python3 -c 'import numpy as np; print(np.linalg.solve([[2,1],[1,2]], [4,5]))'
```

Each pod verifies its downloads during initialization. The root filesystem,
toolchain and Python packages are read-only during jobs. Scratch files
disappear on replacement or eviction. The pods have no Kubernetes token,
Service, public listener or persistent disk. Bootstrap uses DNS and public
HTTPS. The F4 client further confines jobs, including disabling networking.
Use only trusted code and secret-free inputs. All callers in a pool share
a Unix user and resource limits.

## Maintenance

- Check for active work first. The ConfigMap hash rolls both pools. A
  rolling replacement waits for the new worker to pass smoke.py and listen
  before retiring the old pod, but retirement disconnects remaining sessions
  and invalidates caches. A cold start needs all downloads to succeed.
- Review Renovate proposals for the worker image and requirements together
  with [the digest admission procedure](../../../../../../docs/dependency-management.md).
  Keep Lean aligned with the project's lean-toolchain. Compare the Debian
  packages in setup.sh with the signed stable and security indexes for the
  image's Debian release. Check each download URL and SHA-256.
- For Python updates, resolve the full dependency set in the pinned Linux
  amd64 image using pip with `--only-binary=:all:`. Verify each selected
  wheel's hash against PyPI and update requirements.txt, including transitive
  dependencies. Test the install with the flags in setup.sh and run smoke.py
  using the read-only mounts in base/worker.yaml. A Python minor upgrade also
  needs the site-packages path checked.
- After Flux applies the revision, check both Deployment rollouts separately.
  Inspect `kubectl -n coset-compute logs deploy/coset -c toolchain` and the
  worker startup log, then repeat for `coset-small`. From this directory
  check both through the actual job sandbox.

```sh
f4 -j 1 -i smoke.py -- python3 -I -B smoke.py
f4 --small -j 1 -i smoke.py -- python3 -I -B smoke.py
f4 -- lean --version
f4 --small -- lean --version
```

The client needs the read persona's pod logs and port-forward permissions
plus a separate Ed25519 identity. Only the public key belongs in
`authorized_keys`. Rotate it via GitOps.
