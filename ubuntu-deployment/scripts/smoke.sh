#!/usr/bin/env bash
# End-to-end smoke test for both environments. Run on the box (dev
# vhosts only resolve to the LAN IP, so only the box / a VPN client
# reaches them). Exits non-zero if any check fails.
#
#   bash ubuntu-deployment/scripts/smoke.sh [dev|prod]
set -uo pipefail
case "${1:-}" in
  dev|prod) environments=("$1") ;;
  '') environments=(dev prod) ;;
  *) echo 'Usage: smoke.sh [dev|prod]' >&2; exit 2 ;;
esac

fail=0
check() {  # check <label> <expected-code> <url> — retries while services boot
  # `compose up -d` returns when containers START, but gunicorn workers take
  # ~5-10s and the api has no Docker healthcheck the stabilize loop could
  # wait on — both 23.07 deploys went red on that race. Retry up to 30s.
  local tries=6 code
  for ((i = 1; i <= tries; i++)); do
    code=$(curl -sL -o /dev/null -w '%{http_code}' --max-time 12 "$3" || echo 000)
    if [[ "$code" == "$2" ]]; then echo "  ok   $1 ($code)"; return; fi
    (( i < tries )) && sleep 5
  done
  echo "  FAIL $1 (got $code, want $2) $3"; fail=1
}

# A successful SPA fallback is not a successful static-asset response.
check_asset() { # check_asset <label> <mime> <url>
  local i result
  for ((i = 1; i <= 6; i++)); do
    result=$(curl -sL -o /dev/null -w '%{http_code} %{content_type}' --max-time 12 "$3") || result='unreachable'
    if [[ "$result" == "200 $2" || "$result" == "200 $2;"* ]]; then
      echo "  ok   $1 ($result)"; return
    fi
    (( i < 6 )) && sleep 5
  done
  echo "  FAIL $1 (got $result, want 200 $2) $3"; fail=1
}

# v3 POST check — all v3 endpoints are POST-only
check_post() {  # check_post <label> <expected-code> <url> <json-body>
  local tries=6 code
  for ((i = 1; i <= tries; i++)); do
    code=$(curl -s -o /dev/null -w '%{http_code}' --max-time 12 \
      -X POST -H 'Content-Type: application/json' --data-binary @- "$3" <<< "$4" || echo 000)
    if [[ "$code" == "$2" ]]; then echo "  ok   $1 ($code)"; return; fi
    (( i < tries )) && sleep 5
  done
  echo "  FAIL $1 (got $code, want $2) $3"; fail=1
}

for env in "${environments[@]}"; do
  if [[ "$env" == dev ]]; then pre=dev.; apex=dev.web10.app; else pre=; apex=web10.app; fi
  echo "== $env =="
  check "api docs"     200 "https://api.${pre}web10.app/docs"
  check "api readiness" 200 "https://api.${pre}web10.app/ready"
  check "auth ui"      200 "https://auth.${pre}web10.app/"
  check "social"       200 "https://social.${pre}web10.app/"
  check "rtc"          200 "https://rtc.${pre}web10.app/"
  check "minio"        200 "https://minio.${pre}web10.app/minio/health/live"
  check "marketing"    200 "https://www.${pre}web10.app/"
  check "apex marketing" 200 "https://$apex/"
  check_asset "homepage fractal" image/jpeg "https://$apex/hero-fractal.jpg"
  check_asset "homepage portrait" image/jpeg "https://$apex/founder-2022.jpg"
  check_asset "header logo" image/png "https://$apex/brand/logo-lockup-dark.png"
  if [[ -n ${1:-} && -n ${GIT_COMMIT:-} ]]; then
    deployed=""
    for ((i = 1; i <= 6; i++)); do
      deployed=$(curl -fsS --max-time 12 "https://www.${pre}web10.app/status.json?commit=$GIT_COMMIT" \
        | python3 -c 'import json,sys; print(json.load(sys.stdin)["commit"])' 2>/dev/null) || deployed=""
      [[ "$deployed" == "$GIT_COMMIT" ]] && break
      (( i < 6 )) && sleep 5
    done
    if [[ "$deployed" == "$GIT_COMMIT" ]]; then
      echo "  ok   deployed commit ($GIT_COMMIT)"
    else
      echo "  FAIL $env did not serve the expected commit ($GIT_COMMIT)"; fail=1
      continue
    fi
  fi

  # v3 smoke — full auth flow: signup → login → use token.
  # Signup writes one synthetic account, so never run it against production.
  if [[ "$env" == dev ]]; then
  echo "  -- v3 --"
  APISRV="https://api.${pre}web10.app"
  U="smoke$(date +%s%N)"
  P="smoketest123"

  # Sign up (no auth needed). v3 echoes the created user back —
  # {"username":...,"phone":"","email":""} — not v2's "status":"ok".
  SU=$(curl -s --max-time 15 -X POST "$APISRV/v3/signup" \
    -H 'Content-Type: application/json' \
    --data-binary @- <<< "{\"username\":\"$U\",\"password\":\"$P\"}")
  SU_CODE=$(echo "$SU" | grep -o "\"username\":\"$U\"" || echo "")
  if [[ -n "$SU_CODE" ]]; then
    echo "  ok   v3 signup"
  else
    echo "  FAIL v3 signup"; fail=1
  fi

  # Login — get token (reuse the same username from signup)
  LOGIN=$(curl -s --max-time 15 -X POST "$APISRV/v3/login" \
    -H 'Content-Type: application/json' \
    --data-binary @- <<< "{\"username\":\"$U\",\"password\":\"$P\"}")
  TOKEN=$(echo "$LOGIN" | python3 -c "import sys,json; print(json.load(sys.stdin).get('token',''))" 2>/dev/null || echo "")
  if [[ -n "$TOKEN" ]]; then
    echo "  ok   v3 login (got token)"
  else
    echo "  FAIL v3 login"; fail=1
  fi

  # Authenticated v3 endpoints (all require token)
  if [[ -n "$TOKEN" ]]; then
    check_post "v3 stats"              200 "$APISRV/v3/stats" "{\"token\":\"$TOKEN\"}"
    check_post "v3 profile"            200 "$APISRV/v3/profile" "{\"token\":\"$TOKEN\"}"
    # /v3/read is always group-scoped (KB: sdk/api.md) — a bare {token,service}
    # body hits the no-groups guard (CRUD/401). "me" = the user's own docs.
    check_post "v3 documents read"     200 "$APISRV/v3/read" "{\"token\":\"$TOKEN\",\"service\":\"web10\",\"groups\":[\"me\"]}"
    check_post "v3 groups list"        200 "$APISRV/v3/groups/list" "{\"token\":\"$TOKEN\"}"
    check_post "v3 appstore list"      200 "$APISRV/v3/apps/list" "{\"token\":\"$TOKEN\"}"
    check_post "v3 contracts list"     200 "$APISRV/v3/app-contracts/list" "{\"token\":\"$TOKEN\"}"
    check_post "v3 media list"         200 "$APISRV/v3/media/list" "{\"token\":\"$TOKEN\",\"limit\":1,\"offset\":0}"
  fi
  fi
done

exit $fail
