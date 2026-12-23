# Dependency management: proposers, tiers, and rollout safety

See `supply-chain-design.md` for the first-party image trust model and
`.github/renovate.json5` for executable policy.

## One proposer per pin

Every pin has exactly one untrusted proposer; CI and the main-protection
ruleset decide every merge:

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
`//.github:renovate_config_test` validates the config in the universal Bazel gate.

## Trust tiers

| Tier                    | Examples                                                                   | Policy                                                                                                                                   |
| ----------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| First-party actions     | `actions/*`, `renovatebot/*`                                               | no cooldown                                                                                                                              |
| Standalone tools & libs | npm catalog, go.mod, debug CLIs                                            | 3-day cooldown (mirrors pnpm `minimumReleaseAge`)                                                                                        |
| Cluster-coupled tools   | talm, talosctl, flux CLI, boot-to-talos                                    | one grouped PR, never merges ahead of the paired substrate move (version-skew test enforces)                                             |
| Substrate doorbells     | kubectl+kubernetesVersion, Talos installer, cozy-installer, tofu providers | the PR **starts** the upgrade runbook; merging it is the runbook's **last** step, so Git never claims a version the cluster does not run |

Majors additionally wait for a dependency-dashboard click. Security PRs
(OSV) bypass cooldown and carry the `security` label.

No automerge anywhere yet: tiers earn automerge after watched clean cycles,
the same arc as the image-provenance VAP Warn→Deny flip. Graduation
criteria per tier: ≥3 consecutive clean cycles (created → CI green → merged
→ converged with no manual fixup), and only for tiers whose CI gates
actually exercise the artifact.

## Due diligence per PR

1. CI gates (automatic): the universal Bazel gate — `test //...` carries
   the source-policy/version-skew tests, the actions-allowlist and
   renovate-config checks, and fresh-download verification of every
   lockfile entry on both platforms (`//tools:multitool_lock_test`) —
   plus, on tool-pin diffs, `//tools:pins` fetch/unpack verification.
2. Review (human/agent): read the upstream changelog Renovate embeds; for
   anything cluster-coupled or substrate, that means the release notes, not
   the diff summary.
3. Post-merge (the real gate for cluster tools): babysit Flux convergence
   and the affected drills. Pre-merge CI cannot validate a cluster-facing
   CLI's behavior; do not read green checks as behavioral validation.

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
`//.github:actions_allowlist_test` fails any PR whose workflows use a third-party
ref the file does not carry. A new action digest follows this
ordering:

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
