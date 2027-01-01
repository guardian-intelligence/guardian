#!/usr/bin/env bash
# A broken renovate.json5 does not fail the scheduled run — Renovate files a
# config-error issue, skips the repo, and exits 0: a silently dead proposer.
# Run this test when editing the config. The validator ships inside the renovate
# distribution, fetched here at the same release as the in-cluster image
# (the grouping rule in renovate.json5 moves both pins together).
set -euo pipefail

node_dir="$(cd "$(dirname "$1")" && pwd -P)"
npx="$2"
export npm_config_cache="$TEST_TMPDIR/npm-cache"
PATH="$node_dir:$PATH" \
  "$npx" --yes -p renovate@43.288.0 renovate-config-validator --strict .github/renovate.json5
