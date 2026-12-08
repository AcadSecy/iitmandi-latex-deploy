#!/bin/sh
# Mocked browser checks of GitHub sync on a fresh disposable stack.
# Run on the Docker host from this folder:
#   ./run-mock-checks.sh                     # live image as published
#   GITHUB_SYNC_SRC=/path/to/services/web/modules/github-sync/app/src \
#     ./run-mock-checks.sh                   # live image with module sources from a checkout
# Options (environment): MODE=full|link-only, STRICT=1|0 (0 makes the mock
# answer the token exchange in JSON whatever the Accept header),
# EXPECT_LINK=ok|fail, KEEP=1 to leave the stack running.
# Results: out/results.json and out/*.png. Everything is torn down at the end.
set -eu
cd "$(dirname "$0")"
PW_IMAGE=mcr.microsoft.com/playwright:v1.49.1-noble
FILES="-f compose.yml -f compose.mock.yml"
[ -n "${GITHUB_SYNC_SRC:-}" ] && FILES="$FILES -f compose.source.yml"
export GITHUB_SYNC_SRC="${GITHUB_SYNC_SRC:-}"

cleanup() {
  rm -f e2e/users.json e2e/service-logs.txt
  if [ "${KEEP:-0}" != 1 ]; then
    # shellcheck disable=SC2086
    docker compose $FILES down -v --remove-orphans >/dev/null 2>&1 || true
  fi
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP

if [ ! -f certs/server.pem ]; then
  mkdir -p certs
  ( cd certs
    openssl req -x509 -newkey rsa:2048 -nodes -keyout ca.key -out ca.pem -days 3 -subj "/CN=pilot mock CA" 2>/dev/null
    openssl req -newkey rsa:2048 -nodes -keyout server.key -out server.csr -subj "/CN=github.com" 2>/dev/null
    printf 'subjectAltName=DNS:github.com,DNS:api.github.com\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' > ext.cnf
    openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -CAcreateserial -out server.pem -days 3 -extfile ext.cnf 2>/dev/null
    chmod 644 ca.pem server.pem server.key )
fi
./make-stack-secrets.sh >/dev/null

# shellcheck disable=SC2086
docker compose $FILES down -v --remove-orphans >/dev/null 2>&1 || true
# shellcheck disable=SC2086
docker compose $FILES up -d --wait --wait-timeout 900 mongo redis ghmock >/dev/null 2>&1
# shellcheck disable=SC2086
docker compose $FILES up -d web >/dev/null 2>&1
printf 'waiting for the web container'
i=0
until [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:${PILOT_PORT:-18050}/login)" = 200 ]; do
  i=$((i + 1)); [ $i -gt 180 ] && { echo ' timed out'; exit 1; }
  printf '.'; sleep 5
done
echo ' up'

umask 077
rm -rf out
mkdir -p e2e out
printf '{' > e2e/users.json
sep=''
for role in owner editor reader outsider; do
  # shellcheck disable=SC2086
  url=$(docker compose $FILES exec -T web sh -c \
    "cd /overleaf/services/web && node modules/server-ce-scripts/scripts/create-user.mjs --email=pilot-$role@example.test" 2>/dev/null \
    | grep -o 'http[^ ]*' | tail -1)
  [ -n "$url" ] || { echo "could not create the $role test account"; exit 1; }
  printf '%s"%s":{"email":"pilot-%s@example.test","url":"%s"}' "$sep" "$role" "$role" "$url" >> e2e/users.json
  sep=','
done
printf '}\n' >> e2e/users.json

ip_of() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$1"; }
MOCK_IP=$(ip_of wf-p50-ghmock-1)
MONGO_IP=$(ip_of wf-p50-mongo-1)
cp e2e-mock.cjs e2e/
status=0
# The browser container runs as the invoking user, so everything it writes
# here stays removable without root.
docker run --rm --network host --cpus 4 --memory 4g --shm-size 1g \
  --user "$(id -u):$(id -g)" -e HOME=/tmp -e npm_config_cache=/tmp/npm-cache \
  -e PILOT_URL="http://127.0.0.1:${PILOT_PORT:-18050}" \
  -e MOCK_IP="$MOCK_IP" -e MONGO_IP="$MONGO_IP" -e MODE="${MODE:-full}" \
  -e STRICT="${STRICT:-1}" -e EXPECT_LINK="${EXPECT_LINK:-ok}" -e OUT=/work/out \
  -v "$PWD/e2e:/work" -v "$PWD/out:/work/out" -w /work "$PW_IMAGE" \
  sh -c 'npm ls playwright mongodb >/dev/null 2>&1 || npm i --no-save --no-audit --no-fund --silent playwright@1.49.1 mongodb@6 >/dev/null; node e2e-mock.cjs' \
  || status=$?

# The services write their logs to /var/log/overleaf/*.log inside the
# container; "docker compose logs" shows only the container's own output.
# Scan both. The copy stays in e2e/ (mode 0600) and is removed on exit.
# shellcheck disable=SC2086
docker compose $FILES exec -T web sh -c 'cat /var/log/overleaf/*.log' > e2e/service-logs.txt 2>/dev/null || true
# shellcheck disable=SC2086
web_lines=$(docker compose $FILES exec -T web sh -c 'wc -l < /var/log/overleaf/web.log' 2>/dev/null | tr -dc 0-9)
# shellcheck disable=SC2086
docker compose $FILES logs --no-log-prefix web >> e2e/service-logs.txt 2>/dev/null || true

# Warnings and errors, for diagnosis (token lines dropped).
grep -E '"level":(40|50)' e2e/service-logs.txt | grep -vE 'ghu_|ghr_|mock-client-secret' \
  | tail -300 > out/web-warnings.log || true

# Tokens and the client secret must not reach any log (count only).
n=$(grep -c -E 'ghu_mock|ghr_mock|mock-client-secret-not-real' e2e/service-logs.txt || true)
echo "service log lines checked: $(wc -l < e2e/service-logs.txt) (web.log: ${web_lines:-missing}); lines containing a token or the client secret: $n"
[ "$n" = 0 ] || status=1
[ "${web_lines:-0}" -gt 0 ] || { echo "web.log was empty or missing, so the log check proves nothing"; status=1; }
exit $status
