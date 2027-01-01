# GitHub as code — main's ruleset

`src/infrastructure/bootstrap/guardian-github` describes the GitHub object
that gates merges: main's `main-protection` ruleset. Everything below is
copy-paste executable.

## Why this root exists

On 2026-07-24, #1132 collapsed every PR check into one `build-and-test`
workflow. main's ruleset still required `build`, `derive`, `site-perf-gate`,
and `shortty-smoke-gate` — workflows that no longer existed, so those contexts
could never report. Every branch cut after the rename was permanently
unmergeable. Nothing caught it, for two compounding reasons:

- the ruleset lived only in the GitHub UI, so no diff could show the drift;
- an unreportable required check sits **pending**, not failed, so the PR is
  BLOCKED with a green check list and nothing pages.

Main has no required status checks. The manual `build-and-test` workflow
can be started with `gh workflow run build-and-test.yml`. Requiring that
job would leave ordinary PRs waiting indefinitely. The infrastructure
tests check that the workflow stays manual and the ruleset has no required
checks.

## Credentials

One fine-grained personal access token on **guardian-intelligence** with
repository Administration (read/write) — the ruleset. It rides
`GITHUB_TOKEN`; no broader credential exists for this root.

The value lives at `kv/guardian/guardian-mgmt/tofu-system/github` and
reaches the runner through the `tofu-github` ExternalSecret. Minting or
rotating it is the GitHub UI (fine-grained PATs expire — set the maximum
horizon and calendar the renewal) plus the routine writer-token relay
(`docs/secrets.md`, "Adding a secret for a third-party integration"). No
App token substitutes: the platform App is scoped to ghcr reads, and the
release projector PAT is `write:packages` only.

The write this token cannot make — binding a repository to an App
installation — is not managed here at all: App installation grants are
owner-UI-managed and recorded in
[`docs/github-apps.md`](../../../docs/github-apps.md), the same class as
App installations themselves.

The `homebrew-tap` repository and the `digital-guardian-software` customer
fleet repositories were un-managed when Postflight was retired: `removed`
blocks with `destroy = false` forget them from state without touching the
repositories. Once an apply has forgotten them, those blocks, the `customer`
provider, and `var.github_customer_token` (still read from the same secret
until then) can be deleted.

Routine changes to this root are PRs. The CronJob currently runs in
plan mode (docs/tofu-gitops-design.md). The declared independent review
policy is separate from CI. Check the effective rules before relying on it
or enabling apply. The workstation path is
break-glass only:
[tofu-runner-operations.md](tofu-runner-operations.md).

## First run is an import, not an apply

The ruleset predates this root. A plan that proposes to _create_ it means the
import did not happen — stop and fix that, never let it create a second
`main-protection`.

```sh
cd src/infrastructure/bootstrap/guardian-github

tofu import github_repository_ruleset.guardian_main guardian:19596988
```

**The gate: `tofu plan` must report no changes before any apply.** Anything
else is drift between this file and reality — reconcile the file to reality
first, then change reality through the file.

## Inspecting live rules

```sh
gh api repos/guardian-intelligence/guardian/rules/branches/main
gh api repos/guardian-intelligence/guardian/rulesets
gh api repos/guardian-intelligence/guardian/rulesets/19596988/history
gh api repos/guardian-intelligence/guardian/rulesets/19596988/history/<version_id>
```

`gh api repos/.../branches/main/protection` returns **404 Branch not
protected** for a ruleset-protected branch. That 404 means "not classic branch
protection", not "unprotected" — do not read it as the latter.
