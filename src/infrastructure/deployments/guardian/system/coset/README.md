# Coset compute

Flux deploys two disposable Lean workspaces through guardian-system. Use the
worker for heavy checks. The small pool is explicitly selected and shares
the management node. The limits apply to all concurrent work in the pool.

| Pool | Host | CPU limit | Memory limit | Scratch limit |
| --- | --- | ---: | ---: | ---: |
| worker | ash-worker0 | 16 | 64 GiB | 24 GiB |
| small | ash-water | 3 | 8 GiB | 8 GiB |

Each pod fetches and checks the Linux toolchain once. All source, caches and
build products under /tmp disappear on replacement or eviction. The kit
volume and root filesystem are read-only while builds run. These workers
have no Kubernetes token, service, external listener or persistent disks.
They allow DNS and public HTTPS, including for bootstrap. Only run trusted
research code. All callers within a pool share a Unix user and resource limits.

The client needs the read persona's pod logs and port-forward permissions
plus a separate Ed25519 identity. Only the public key belongs in
`authorized_keys`. To rotate, change that file via GitOps. Its ConfigMap
hash rolls both pods, disconnecting active jobs and invalidating caches.
Check with other users first. Check initialization with
`kubectl -n coset-compute logs deploy/coset -c toolchain` and capacity with
`kubectl -n coset-compute top pods`. A worker with a bad download or hash
stays unavailable until bootstrap succeeds.
