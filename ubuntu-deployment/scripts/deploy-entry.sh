#!/usr/bin/env bash
# The only command a GitHub deploy key may run on the box. Install root-owned at
# /usr/local/sbin/web10-deploy and pin it per key in authorized_keys:
#   restrict,command="/usr/local/sbin/web10-deploy dev" ssh-ed25519 AAAA...
# The caller supplies a commit SHA and nothing else; a leaked key can only
# redeploy the current tip of its own branch.
set -euo pipefail

case "${1:-}" in
  dev) branch=dev ;;
  prod) branch=main ;;
  *) echo 'Deploy refused: unknown environment' >&2; exit 2 ;;
esac
sha=${SSH_ORIGINAL_COMMAND:-}
[[ $sha =~ ^[0-9a-f]{40}$ ]] || { echo 'Deploy refused: expected one commit SHA' >&2; exit 2; }

root="${WEB10_DEPLOY_PARENT:-/opt}/web10-$1"
cd "$root"
git fetch -q --no-tags origin "refs/heads/$branch"
[[ $(git rev-parse FETCH_HEAD) == "$sha" ]] || { echo 'Deploy refused: not the branch tip' >&2; exit 1; }

script=$(mktemp)
trap 'rm -f "$script"' EXIT
git show "$sha:ubuntu-deployment/scripts/deploy-remote.sh" > "$script"
DEPLOY_ENV=$1 DEPLOY_SHA=$sha DEPLOY_ROOT=$root bash "$script"
