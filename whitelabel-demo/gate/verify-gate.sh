#!/usr/bin/env bash
# Read-only denial & CORS verification for the TorahAnytime demo password gate (DEMO2).
# Does NOT print or store any credentials. Run against the live HTTPS demo edge:
#
#   ./whitelabel-demo/gate/verify-gate.sh
#
# Optional env overrides:
#   BASE_DOMAIN=torah.web10.app

set -euo pipefail

BASE_DOMAIN="${BASE_DOMAIN:-torah.web10.app}"
FAIL=0

check_code() {
  local label="$1"
  local url="$2"
  local expected="$3"
  shift 3
  local code
  code="$(curl --silent --show-error --max-time 15 --output /dev/null --write-out '%{http_code}' "$@" "$url" || echo "ERR")"
  if [[ "$code" =~ ^($expected)$ ]]; then
    echo "PASS  [$code] $label"
  else
    echo "FAIL  [$code != $expected] $label ($url)"
    FAIL=1
  fi
}

echo "== Unauthenticated denials on ${BASE_DOMAIN} =="
check_code "social root redirects to gate"        "https://${BASE_DOMAIN}/"                     "302"
check_code "social deep link redirects to gate"   "https://${BASE_DOMAIN}/feed"                 "302"
check_code "social unfurl returns 401"            "https://${BASE_DOMAIN}/preview/unfurl?url=https://example.com" "401"
check_code "auth UI redirects to gate"            "https://auth.${BASE_DOMAIN}/"                "302"
check_code "API root returns 401"                 "https://api.${BASE_DOMAIN}/docs"             "401"
check_code "API ready returns 401"                "https://api.${BASE_DOMAIN}/ready"            "401"
check_code "API query returns 401"                "https://api.${BASE_DOMAIN}/v3/query"         "401" -X POST -H "Content-Type: application/json" -d '{}'
check_code "API HLS manifest returns 401"         "https://api.${BASE_DOMAIN}/v3/media/hls/manifest?doc_id=x&sig=y" "401"
check_code "MinIO root returns 401"               "https://minio.${BASE_DOMAIN}/"               "401"
check_code "RTC root returns 401"                 "https://rtc.${BASE_DOMAIN}/"                 "401"

echo "== Gate login portal reachable =="
check_code "gate portal loads"                    "https://${BASE_DOMAIN}/_gate/"               "200"

echo "== CORS preflight checks =="
preflight_headers="$(curl --silent --show-error --max-time 15 -D - -o /dev/null \
  -X OPTIONS \
  -H "Origin: https://${BASE_DOMAIN}" \
  -H "Access-Control-Request-Method: POST" \
  "https://api.${BASE_DOMAIN}/v3/query")"
if echo "$preflight_headers" | grep -qi "^access-control-allow-origin: https://${BASE_DOMAIN}"; then
  echo "PASS  API preflight echoes exact allowed Origin"
else
  echo "FAIL  API preflight missing exact allowed Origin"
  FAIL=1
fi
if echo "$preflight_headers" | grep -qi "^access-control-allow-credentials: true"; then
  echo "PASS  API preflight enables Allow-Credentials"
else
  echo "FAIL  API preflight missing Allow-Credentials"
  FAIL=1
fi

evil_headers="$(curl --silent --show-error --max-time 15 -D - -o /dev/null \
  -X OPTIONS \
  -H "Origin: https://evil.example" \
  -H "Access-Control-Request-Method: POST" \
  "https://api.${BASE_DOMAIN}/v3/query")"
if echo "$evil_headers" | grep -qi "^access-control-allow-origin:"; then
  echo "FAIL  API preflight echoed disallowed Origin"
  FAIL=1
else
  echo "PASS  API preflight omits Allow-Origin for disallowed origin"
fi

echo "== Wrong-password denial check =="
wrong_code="$(curl --silent --show-error --max-time 15 --output /dev/null --write-out '%{http_code}' \
  -X POST -H "Content-Type: application/json" \
  -d '{"username":"demo","password":"definitely-wrong-password-check","keepMeLoggedIn":false}' \
  "https://${BASE_DOMAIN}/_gate/api/firstfactor" || echo "ERR")"
if [[ "$wrong_code" == "401" || "$wrong_code" == "403" || "$wrong_code" == "429" ]]; then
  echo "PASS  [$wrong_code] wrong password rejected"
else
  echo "FAIL  [$wrong_code] wrong password was not rejected with 401/403/429"
  FAIL=1
fi

exit "$FAIL"
