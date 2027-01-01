This is a Bazel polyglot monorepo and a free open-source repository housing all code including infrastructure and applications for Guardian Intelligence, a company founded by the user.

The management cluster runs Cozystack, variant `isp-full` with opt-in Gateway API.

<operations_guidelines>

- Merging to main starts deployment automatically for changed workloads. Git history alone identifies every artifact that ever served traffic.
- GitOps: never maintain manual configuration, apply changes through IaC. Things that don't belong in git: Secrets, data, cluster/node state.
- Roll Forward, not Backward: avoid data corruption/security issues by root-causing issues and rolling the cluster forward to a known good state.
- Feature Flag client code, not services: it's impossible to reason about how a service will behave with a runtime configuration change. Prefer rolling restarts with a different OCI and direct traffic safely.
  </operations_guidelines>

<development_loop>
For repository changes, ship small fixes promptly. Opening and merging PRs
is pre-authorized.

1. Start a git worktree from `origin/main`. Make the change, review the diff
   and run focused local checks appropriate to the risk.
2. Open a PR with `gh`, address any blocking review comments and merge as
   soon as it is ready. Skip the routine full build and CI wait. The full
   suite is available on demand with `gh workflow run build-and-test.yml`.
3. Let the image publisher and Flux deploy automatically. Check the affected
   site periodically or when a change warrants it. Fix problems promptly in
   a follow-up change. Routine edits need no extended rollout or alert watch.
4. Report what merged and what you verified. Distinguish a merge from a
   verified production rollout.

Optional:

- Learn what development tooling exists with `aspect --help`
- Install tools if this is first time setup: `eval "$(tools/bootstrap.sh path)" && aspect tools install && eval "$(aspect tools path)"`. Before cluster access, select the authentication route for the execution environment from `docs/agent-environment-authentication.md`. Tool shims installed by `aspect tools install` are available in `./.guardian/tools/bin`.

```sh
aspect infra watch                       # live Flux status with repo-pinned kubectl
aspect infra watch --mode=convergence    # ntfy stream: Flux convergence alerts only
aspect infra watch --mode=stream         # ntfy stream: all alerts, no cluster access
```

For deployment troubleshooting, use
`tools/ops/cluster-watch --status --until-ready --revision <merge-commit>`.
Check the ImagePolicies and ImageUpdateAutomation in
`src/infrastructure/deployments/guardian/imageops` for stalled image pins.
Check Flagger and Alerta for failed canaries.

House rules

- The codebase is yours, even these rules and this file is up to yours to modify.
- Hold these rules loosely. Move fast and break things: optimize for iteration speed, accept mistakes (even repeated ones), and use your own judgment to avoid looping or thrashing.
- Do not use administration CLIs as a second control plane, use them for reads. Rely on Flux to converge the cluster after merge.
- If relevant to your task, clean up any hanging resources in the cluster post-merge.
  </development_loop>

<web_workspace>

- Use `vp` (vite-plus), never raw `pnpm` — the system pnpm strips vp-specific
  fields out of `pnpm-lock.yaml`. If that happens, `git checkout pnpm-lock.yaml`
  and re-run `CI=true vp install`. Reach the package manager via `vp pm` if you
  genuinely need it.
- Don't use `corepack`.
- `vp install` / `vp dev` / `vp run ready` (lint + test + typecheck + build) all
  run from the repo root.
  </web_workspace>

<products>
- Postflight - discontinued 2026-12-05; its code, workloads, and data were removed from the repository and cluster.
- "Wake Up, Mythra!" (WUM) - Web game (native mobile apps planned) online cooperative city simulation tied to real-world dog parks.
</products>

Small note: `docs/TRIBAL_KNOWLEDGE.md` is useful to read for tricky issues.
