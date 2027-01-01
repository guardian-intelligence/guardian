# Supply chain: provenance, inventory, and promotion

The `images` workflow publishes `edge` tags on `ghcr.io/guardian-intelligence/*`
only from pushes to main. Admission requires images in the workload
namespaces below to be digest-pinned from an allowlisted registry.
Consumers use the digests recorded in Git. The images are unsigned.

## Image inventory

The inventory is split and mostly generated:
`src/infrastructure/bootstrap/bundle/images.declared.lock` hand-declares
only what no repo manifest renders (bootstrap artifacts, Talos/k8s system
images, operator-spawned workloads, Go-tool-referenced job images), and
`//src/infrastructure/cmd/imageset` derives the complete **union lock** by
adding every digest-pinned image ref extracted from the manifest trees. The
derivation is a pure function of the checkout — local tests, drive builds, and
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

On a push to main, `images.yml` builds and publishes the images whose
inputs changed. Publication makes the new digests eligible for promotion.
The repository-wide `build-and-test` workflow runs only on manual dispatch.
Neither merging nor publishing waits for it.

First-party workload pins move by Flux image automation
(deployments/guardian/imageops): an ImagePolicy with digest reflection
follows each `edge` tag, and the ImageUpdateAutomation commits the
tag@digest bump straight to main as the `guardian-promotions` GitHub App,
through the main-protection ruleset's bypass. The admission policy enforces
digest pinning at apply time, and Flagger gates the rollout where a Canary
exists. Third-party workload images are ordinary dependencies: Renovate
proposes their bumps as reviewed PRs.

The `guardian-github` OpenTofu root declares the main ruleset and the
guardian-promotions App bypass. It requires no status checks. Git records
the digest selected for deployment. Flux tracks whether a newer build
is available.

## Admission backstop (ValidatingAdmissionPolicy)

The cluster enforces image policy at the API server. `guardian-image-provenance`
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
