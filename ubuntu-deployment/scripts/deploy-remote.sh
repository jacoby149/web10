#!/usr/bin/env bash
set -euo pipefail

fail() { printf 'Deploy refused: %s\n' "$*" >&2; exit 1; }

case "${DEPLOY_ENV:-}" in
  dev) branch=dev; provider=api.dev.web10.app ;;
  prod) branch=main; provider=api.web10.app ;;
  *) fail 'unknown deployment environment' ;;
esac
[[ ${DEPLOY_SHA:-} =~ ^[0-9a-f]{40}$ ]] || fail 'invalid commit SHA'
[[ ${DEPLOY_ROOT:-} == /* ]] || fail 'an absolute deployment checkout is required'
cd "$DEPLOY_ROOT" || fail 'deployment checkout not provisioned'
[[ -d .git ]] || fail 'deployment checkout must be a dedicated git clone'

# Serialize on the host as well as inside each GitHub Actions concurrency group.
exec 9>.git/web10-deploy.lock
flock -w 90 9 || fail 'deployment checkout is busy'
tracked_state=$(git status --porcelain --untracked-files=no)
[[ -z $tracked_state ]] || fail 'tracked checkout changes present'
git fetch --no-tags origin "refs/heads/$branch"
[[ $(git rev-parse FETCH_HEAD) == "$DEPLOY_SHA" ]] || fail 'requested commit is no longer the branch tip'
git -c advice.detachedHead=false checkout --detach "$DEPLOY_SHA"
GIT_COMMIT=$(git rev-parse --short HEAD)
STATUS_VERSION=$(awk 'NR == 1 { print $1; exit }' knowledge-base/changelogs/CHANGELOG.md)
[[ $STATUS_VERSION =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || fail 'invalid or missing status version'
export GIT_COMMIT STATUS_VERSION

stack="web10-$DEPLOY_ENV"
cd ubuntu-deployment
env_file="env.$DEPLOY_ENV"
if [[ ! -f $env_file ]]; then
  [[ -f $HOME/web10-ops/$env_file ]] || fail "missing private $env_file"
  ( umask 077; set -C; cat "$HOME/web10-ops/$env_file" > "$env_file" )
fi
compose=(docker compose -p "$stack" --env-file "$env_file" -f docker-compose.ecosystem.yml -f "docker-compose.debian-$DEPLOY_ENV.yml")
# Compose resolves dotenv quoting and multiline values. Do not print the
# rendered config, source the shared .env, or generate/rotate secrets in CI.
existing_minio=$("${compose[@]}" ps -aq minio 2>/dev/null) || fail 'cannot inspect target stack'
if ! "${compose[@]}" config --format json 2>/dev/null | python3 -c '
import json
import subprocess
import sys

def require(ok):
    if not ok:
        raise ValueError()

try:
    cfg = json.load(sys.stdin)
    services = cfg["services"]
    password = services["minio"]["environment"]["MINIO_ROOT_PASSWORD"]
    api = services["api"]["environment"]
    require(cfg["name"] == sys.argv[1])
    require(api["PROVIDER"] == sys.argv[2])
    require(api["CLICKHOUSE_HOST"] == sys.argv[1] + "-clickhouse")
    require(api["S3_ENDPOINT"] == "http://" + sys.argv[1] + "-minio:9000")
    require(password and password.strip() and password != "minioadmin" and password == api["S3_SECRET_KEY"])
    if sys.argv[3]:
        ids = sys.argv[3].split()
        require(len(ids) == 1)
        current = json.loads(subprocess.check_output(["docker", "inspect", ids[0]], stderr=subprocess.DEVNULL))
        env = dict(pair.split("=", 1) for pair in current[0]["Config"]["Env"])
        require(env.get("MINIO_ROOT_PASSWORD") == password)
except (ValueError, KeyError, TypeError, IndexError, AttributeError, OSError, subprocess.SubprocessError):
    sys.exit("Resolved stack, provider or MinIO credential check failed; no containers changed.")
' "$stack" "$provider" "$existing_minio"; then
  fail 'check private environment and reconcile the live MinIO credential without rotating it'
fi

# Two database servers on one data directory corrupt it. Refuse while any other
# stack still runs on this stack's volumes.
volumes=$("${compose[@]}" config --format json 2>/dev/null | python3 -c '
import json, sys
print("\n".join(v["name"] for v in json.load(sys.stdin).get("volumes", {}).values()))')
for volume in $volumes; do
  owners=$(docker ps --filter "volume=$volume" --format '{{.Label "com.docker.compose.project"}}|{{.Names}}')
  while IFS='|' read -r project name; do
    [[ -z $name || $project == "$stack" ]] || fail "$volume is in use by $name"
  done <<< "$owners"
done

# Build before touching running containers, so a broken build changes nothing.
"${compose[@]}" build
printf 'Deploying %s at %s\n' "$stack" "$DEPLOY_SHA"
"${compose[@]}" up -d
"${compose[@]}" ps
bash scripts/smoke.sh "$DEPLOY_ENV"
