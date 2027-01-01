# Web workspace

For private ChatGPT cloud tasks, start with
[ChatGPT cloud development](chatgpt-cloud-development.md).

The Guardian web frontend — TanStack Start (SSR on nitro), bundled with
vite-plus. These apps and packages are members of the repo-rooted pnpm
workspace; `pnpm-workspace.yaml`, `package.json`, the catalog, and
`pnpm-lock.yaml` live at the repo root, and every command below runs from
there.

## Dev loop

```bash
vp install
vp dev
vp run ready   # optional lint, tests, type checks and build
```

## Build / ship

The `images` workflow builds and pushes changed images on main. Each
web image runs `vp build` and checks its packaged output. TypeScript and
the package tests run separately in `:web_checks` during a full Bazel
build or on demand. For example, use these targets for Anveio.

```bash
bazelisk build //src/anveio/web:web_checks
bazelisk build //src/anveio/web/site:image
```

Flux checks web image digests every ten seconds and commits updated pins.
Web releases can use previously provisioned dependencies while those
dependencies reconcile a new revision. If a release needs a new secret,
route or service from a different Kustomization, deploy that prerequisite
first and verify it before shipping the dependent change.
