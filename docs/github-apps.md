# GitHub Apps

The inventory below contains first-party Apps only. Third-party Apps are also
used, such as Blacksmith for CI benchmarks. To list every installation:

```sh
gh api --paginate orgs/guardian-intelligence/installations \
  --jq '.installations[] | {app_id, app_slug, id, repository_selection, permissions, events}'
```

For each slug, public App metadata is available with:

```sh
gh api apps/<app-slug>
```

## Inventory

| App                                                                      |                 App ID |          Installation ID | Repository access     | Purpose                                                                                                                                                                                       |
| ------------------------------------------------------------------------ | ---------------------: | -----------------------: | --------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Guardian Promotions](https://github.com/apps/guardian-promotions)       |              `4206397` |              `144138265` | Selected repositories | Gives Flux image automation a distinct bot identity for pushing promotion commits.                                                                                                            |
| [guardian-renovate](https://github.com/apps/guardian-renovate)           |              `4260384` |              `145549950` | Selected repositories | Runs Renovate as a distinct bot identity so dependency commits and PRs trigger the normal validation workflows.                                                                               |
| [guardian-platform-app](https://github.com/apps/guardian-platform-app)   |              `4276780` |              `145993975` | Selected repositories | Shared non-human identity for GitHub API automation that does not need its own installation boundary. Consumers mint short-lived installation tokens instead of using personal access tokens. |

## Guardian Promotions

Flux image automation uses this App to push workload pin commits straight
to main through the ruleset's bypass grant. Every digest such a commit can carry has already
passed the merge gate; the conformance suite re-checks the result
loud-after-merge on main.

- [Flux image automation](../src/infrastructure/deployments/guardian/imageops/)
- [Supply-chain design](supply-chain-design.md)

Required permissions are contents and pull requests write plus metadata read.
Every other permission is disabled. The App has no webhook subscriptions.
Pull requests write is a residue of the retired PR-based promotion path and
can be dropped at the next owner pass over App permissions.

## guardian-renovate

The `guardian-imageops` CronJob mints a short-lived installation token from
the App private key synchronized by External Secrets, then runs Renovate every
six hours. `.github/renovate.json5` is the dependency policy; the CronJob owns only
scheduling, execution, and the success heartbeat that backs its dead-man
alert.

- [Renovate policy](../.github/renovate.json5)
- [In-cluster Renovate scheduler](../src/infrastructure/deployments/guardian/imageops/renovate.yaml)
- [OpenBao-backed App credential](../src/infrastructure/deployments/guardian/imageops/secrets.yaml)
- [Dependency-management policy](dependency-management.md)
- [Configuration validation](../.github/scripts/check-renovate-config.sh)

Required permissions are administration and vulnerability alerts read;
checks, contents, issues, pull requests, statuses, and workflows write;
organization members read; and metadata read. Every other permission is
disabled. The App has no webhook subscriptions.

## guardian-platform-app

This is the default identity for GitHub-facing platform automation. Its
private key lives in OpenBao, and consumers exchange App JWTs minted by the
in-cluster minter endpoint for one-hour installation tokens. The credentials and exception policy are documented in
[GitHub credentials: one App, short-lived tokens](secrets.md#github-credentials-one-app-short-lived-tokens).

No repository consumer currently references this App's ID or private key.
Required permissions are contents, pull requests, statuses, and packages
write; checks and metadata read. Every other permission is disabled. The App
has no webhook subscriptions.
GitHub App `packages: write` does not provide the GHCR push path; the standing
GHCR exception is documented alongside the App.

## Refreshing this inventory

An organization owner with `read:org` can list the installations with:

```sh
gh api --paginate orgs/guardian-intelligence/installations \
  --jq '.installations[] | {app_id, app_slug, id, repository_selection, permissions, events}'
```

Use the
[`sweep-github-app-permissions`](skills/sweep-github-app-permissions/SKILL.md)
manual to reconcile the owned App definitions, installed Apps, repository
allowlists, and first-party permission requests through an owner's browser.
