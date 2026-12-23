# Supply chain: provenance, inventory, and promotion

The root of trust is Git plus CI as the only builder. The only path to an
`edge` tag on `ghcr.io/guardian-intelligence/*` is a merge to reviewed main
history (the `images` workflow publishes on main pushes only), and admission
requires every image the cluster runs to be digest-pinned from an allowlisted
registry. Nothing is signed: every consumer pins digests that came from Git, so
a signature would restate what the pin already says.

## Image inventory

The inventory is split and mostly generated:
`src/infrastructure/bootstrap/bundle/images.declared.lock` hand-declares
only what no repo manifest renders (bootstrap artifacts, Talos/k8s system
images, operator-spawned workloads, Go-tool-referenced job images), and
`//src/infrastructure/cmd/imageset` derives the complete **union lock** by
adding every digest-pinned image ref extracted from the manifest trees. The
derivation is a pure function of the checkout — CI, drive builds, and
offline operators all reproduce identical bytes from the same revision.

The union is revision-exact by design: it contains what the checkout
declares and renders, nothing more. The retired hand-maintained lock
instead _accumulated_ superseded pins so an in-flight blue/green window or
a Git-revert rollback stayed mirror-servable from one haul. That property
is deliberately traded away: a dark rollback now means building (or
retaining) a bundle at the revision being rolled back to, and a standing
air-gapped cluster doing live upgrades must keep its mirror store additive
across syncs rather than serving a single revision's haul. Bring-up from a
drive is unaffected — workloads deploy fresh from the manifests, so no
superseded digest is ever needed.

The offline haul is derived from the union lock and every blob in it is
digest-addressed. `aspect infra bundle` derives the union, syncs the haul, and
runs `bundle --verify` (union, haul and hauler-manifest hash bindings); the
operator repeats that offline as step 0 of dark bring-up, re-deriving the union
from the checkout and byte-comparing it against the drive copy. The drive is
custody: it travels with the operator who also holds the seal key.

## Promotion: how digests move

Deployment pins are decoupled from content changes. A content PR never
moves a pin; when it merges, CI on main builds and pushes the new `edge`
digest, which makes it _eligible_ for promotion — nothing more. Every
digest behind `edge` came from reviewed main history by construction
(`images.yml` publishes on main pushes only), so a pin move needs no
per-digest verification.

First-party workload pins move by Flux image automation
(deployments/guardian/imageops): an ImagePolicy with digest reflection
follows each `edge` tag, and the ImageUpdateAutomation commits the
tag@digest bump straight to main as the `guardian-promotions` GitHub App,
through the main-protection ruleset's bypass. Post-push, the conformance
suite still runs on main (loud-after-merge), the admission policy enforces
digest pinning at apply time, and Flagger gates the rollout where a Canary
exists. Third-party workload images are ordinary dependencies: Renovate
proposes their bumps as reviewed PRs.

The ruleset (required checks + the bot bypass) is the enforcement's
load-bearing half and lives outside Git — it is described and applied by
the `guardian-github` OpenTofu root, with required check `build-and-test`
and the guardian-promotions App as bypass actor.

This deliberately weakens the old invariant "pin == the digest CI builds
from this same commit" to "pin ∈ digests published from main history".
What is bought: content merges stop requiring a round-trip repin commit,
and promotion becomes an automatable, independently-gated step per
service. What is given up: Git alone no longer proves the pin is the
_latest_ build — freshness is the automation's job — and pinning an older
published digest (rollback) remains a legitimate one-line operation rather
than a violation.

## Admission backstop (ValidatingAdmissionPolicy)

Git-side enforcement covers what the repo renders; the in-cluster backstop
covers what actually reaches the apiserver. `guardian-image-provenance`
(base/admission/image-provenance.yaml) requires every container
image in the rendered workload namespaces (tenant-guardian*,
guardian-analytics) to be digest-pinned and to start with
an allowlisted registry prefix (param ConfigMap
`tenant-guardian/guardian-image-provenance-params`; extending it is a
supply-chain decision made in its own reviewed PR). It matches workload
templates as well as Pods so a violation fails the Flux apply synchronously
— the CEL message lands verbatim in the Kustomization status — rather than
admitting cleanly and failing later in ReplicaSet events. VAP is in-process
apiserver CEL: no webhook, no availability dependency in the DR path.

The declared lock is projected into the policy's param ConfigMap
(kustomize `configMapGenerator` over `images.declared.lock` — the file in
git IS the param), so operator-spawned images that reach admission as tag
refs pass by exact declared entry (tag+digest form, e.g. the CNPG images
Cozystack's managed-app machinery spawns in the stage tenants). Everything
else must be digest-pinned from an allowlisted prefix. Admitting a new
operator image is therefore the same reviewed act as any dependency
change: a one-line declared-lock PR.

Enforcement is `Deny`: a violation fails the apply (Flux surfaces the CEL
message in the Kustomization status) or the pod creation (operator
controllers retry against the same denial). The vap-denial-canary asserts
every 10 minutes that the policy still flags a violating probe — pages
critical on silence, since the apiserver exposes no per-policy VAP metrics
on this cluster (verified 1.34.3).
