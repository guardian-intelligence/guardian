# Dependency management: proposers, tiers, and rollout safety

See `supply-chain-design.md` for the first-party image trust model and
`.github/renovate.json5` for executable policy.

## One proposer per pin

Each pin has one proposer. Review dependency changes with the relevant
checks below. GitHub requires no status checks for a merge.

- **Renovate** owns source-plane pins configured in `.github/renovate.json5` —
  including the third-party workload images (Keycloak, Directus) its
  kubernetes manager is scoped to.
- **Flux image automation** (`deployments/guardian/imageops`) owns the
  first-party workload pins that carry `$imagepolicy` setter markers; it
  commits straight to main as `guardian-promotions[bot]` through the
  ruleset bypass. Never hand-roll a pin bump on a marked line.

Renovate runs as a `guardian-imageops` CronJob every six hours using a
short-lived installation token for the `guardian-renovate` App. Its private
key is synchronized from OpenBao by External Secrets; a heartbeat is emitted
only after a successful run, and a dead-man alert fires when scheduled runs
stop succeeding.

Renovate configuration errors do not necessarily fail scheduled runs, so
run `bazelisk test //.github:renovate_config_test` when editing the config.

## Trust tiers

| Tier                    | Examples                                                                   | Policy                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| First-party actions     | `actions/*`, `renovatebot/*`                                               | no cooldown                                                                                                                              |
| Standalone tools & libs | npm catalog, go.mod, debug CLIs                                            | 3-day cooldown (mirrors pnpm `minimumReleaseAge`)                                                                                        |
| Cluster-coupled tools   | talm, talosctl, flux CLI, boot-to-talos                                    | one grouped PR, never merges ahead of the paired substrate move (version-skew test enforces)                                             |
| Substrate doorbells     | kubectl+kubernetesVersion, Talos installer, cozy-installer, tofu providers | the PR **starts** the upgrade runbook; merging it is the runbook's **last** step, so Git never claims a version the cluster does not run |

Majors additionally wait for a dependency-dashboard click. Security PRs
(OSV) bypass cooldown and carry the `security` label.

Renovate automerge is off. Before enabling it for any tier, require checks
that exercise the artifact and observe at least three consecutive updates
pass those checks, merge and converge without manual fixes.

## Due diligence per PR

1. Read the upstream changelog Renovate embeds. For cluster-coupled tools
   and substrate upgrades, read the release notes.
2. Run relevant Bazel tests locally, such as `bazelisk test //tools:multitool_lock_test`
   for fresh downloads of lockfile entries on both platforms. The full
   suite is available through `gh workflow run build-and-test.yml --ref <branch>`.
   Add `-f verify_pins=true` to fetch and unpack `//tools:pins`.
3. For cluster tools, verify Flux convergence and run the affected drills
   after merge to check the CLI's behavior against the cluster.

TODO: replace fetch/unpack verification with a real binary vetting
pipeline — upstream signature/attestation verification per tool (most of
`tools` ships sigstore signatures or signed checksums) and hermetic
behavioral exercise where the tool's real job runs offline (restic repo
roundtrip, k6 local run). Gitleaks gets real
exercise through the pre-commit hook on every commit.

## Images trusted by digest

`base/admission/registry-prefixes.txt` trusts the Python image by exact digest.
A bump adds the new digest and keeps the old one until every rollout is done,
then a second change removes it. Without the old digest, Kubernetes cannot
scale down the previous ReplicaSet and the rollout hangs.

## The Actions allowlist (lockstep or startup_failure)

The repo runs `allowed_actions: selected` with exact-digest patterns.
`src/infrastructure/bootstrap/guardian-github/actions-allowlist.json` is the declared source of truth, and
`bazelisk test //.github:actions_allowlist_test` checks that every third-party
workflow ref appears in the file. Update action digests in this order.

1. Add the new exact digest to the allowlist. The `guardian-github`
   OpenTofu root imports the existing repository Actions policy and reads
   this JSON directly; preserve the old digest during the transition.
2. Verify that the root applied the declared policy and that the live
   selected-actions API contains the new digest before updating workflows.
   A plan-only root reports the change but does not apply it.
3. Update the workflow pin, then remove the superseded digest once no
   workflow needs it.

Skipping live-setting convergence causes a GitHub `startup_failure` before
any job exists. First-party composite actions hosted in this repository
use the same ordering.
First-party `actions/*` refs are exempt through `github_owned_allowed`.
