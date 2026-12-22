#!/bin/bash
# Google sign-in (OpenID Connect), end to end, against an app image:
#
#   bash deploy/server/google-signin-test/run.sh IMAGE
#
# Starts a disposable stack (compose.yml): the image with the server's settings
# and Google sign-in on, MongoDB, Redis and a stand-in for Google
# (provider.mjs). Nothing is published on the host and the stack's network has
# no route out. Then runs google-signin.test.mjs, and last reads every
# container log and the app's own logs for any password, client secret, token
# or authorization code the run used. Removes the stack on exit.
#
# Every password and credential is made for the run and kept in a private
# working directory (GOOGLE_TEST_WORK, default a new temporary one that is
# removed on exit). None is printed.
#
# Optional settings:
#   GOOGLE_TEST_PROJECT           compose project name (google-signin-test)
#   GOOGLE_TEST_CPUS              CPUs per container (2)
#   GOOGLE_TEST_COMPOSE_OVERRIDE  an extra compose file, for example one that
#                                 mounts changed source files into an older image
#   GOOGLE_TEST_WORK              working directory to use and keep
#   GOOGLE_TEST_KEEP=1            leave the stack and the working directory
set -euo pipefail

IMAGE=${1:?usage: run.sh IMAGE}
HERE=$(cd "$(dirname "$0")" && pwd)
export GOOGLE_TEST_IMAGE=$IMAGE
# A working directory this script makes is removed on exit; one the caller
# names is kept.
own_work=0
if [ -z "${GOOGLE_TEST_WORK:-}" ]; then
  GOOGLE_TEST_WORK=$(mktemp -d)
  own_work=1
fi
export GOOGLE_TEST_WORK
export GOOGLE_TEST_UID=${GOOGLE_TEST_UID:-$(id -u)}
export GOOGLE_TEST_GID=${GOOGLE_TEST_GID:-$(id -g)}
WORK=$GOOGLE_TEST_WORK
PROJECT=${GOOGLE_TEST_PROJECT:-google-signin-test}
compose=(docker compose -p "$PROJECT" -f "$HERE/compose.yml")
if [ -n "${GOOGLE_TEST_COMPOSE_OVERRIDE:-}" ]; then
  compose+=(-f "$GOOGLE_TEST_COMPOSE_OVERRIDE")
fi

cleanup() {
  if [ "${GOOGLE_TEST_KEEP:-}" != 1 ]; then
    "${compose[@]}" --profile test down -v --remove-orphans > /dev/null 2>&1 || true
    # It holds the run's passwords, client secret, codes, tokens and logs
    if [ "$own_work" = 1 ]; then rm -rf "$WORK"; fi
  fi
}
trap cleanup EXIT

mkdir -p "$WORK/logs"
chmod 700 "$WORK"
rm -f "$WORK"/logs/*.log "$WORK"/issued-*.txt
rand() { openssl rand -base64 24 | tr -d '/+=' | cut -c1-20; }

# ---- local password accounts (provision.mjs)
{
  echo "local-staff@iitmandi.ac.in $(rand)"
  echo "local-other@iitmandi.ac.in $(rand)"
  echo "alias-owner@example.test $(rand) secondary=alias@students.iitmandi.ac.in"
  echo "site-admin@iitmandi.ac.in $(rand) admin"
  echo "recovery-admin@example.test $(rand) admin"
} > "$WORK/local-accounts.txt"

printf 'OVERLEAF_INVITE_TOKEN_SECRET=%s\nOVERLEAF_SESSION_SECRET=%s\n' "$(rand)$(rand)" "$(rand)$(rand)" > "$WORK/secrets.env"

# What the server's host-only settings change to turn Google sign-in on. The
# last two take away server.env's links to the DCS password page.
cat > "$WORK/google.env" <<EOF
EXTERNAL_AUTH=oidc
OVERLEAF_OIDC_PROVIDER_ID=google
OVERLEAF_OIDC_PROVIDER_NAME=Google
OVERLEAF_OIDC_IDENTITY_SERVICE_NAME="Sign in with Google"
OVERLEAF_OIDC_ISSUER=http://google.test
OVERLEAF_OIDC_AUTHORIZATION_URL=http://google.test/o/oauth2/v2/auth
OVERLEAF_OIDC_TOKEN_URL=http://google.test/token
OVERLEAF_OIDC_USER_INFO_URL=http://google.test/v1/userinfo
OVERLEAF_OIDC_CLIENT_ID=$(rand).apps.google.test
OVERLEAF_OIDC_CLIENT_SECRET=GOCSPX-$(rand)
OVERLEAF_OIDC_ALLOWED_EMAIL_DOMAINS=iitmandi.ac.in,students.iitmandi.ac.in
OVERLEAF_OIDC_RESPONSE_TYPE=code id_token
OVERLEAF_OIDC_AUTO_LOGIN=true
OVERLEAF_OIDC_HOSTED_DOMAIN=*
OVERLEAF_OIDC_PROMPT=select_account
OVERLEAF_OIDC_UPDATE_USER_DETAILS_ON_LOGIN=true
OVERLEAF_PASSWORD_RESET_URL=
OVERLEAF_LOGIN_SUPPORT_TEXT=
EOF

app_ready() {
  for _ in $(seq 1 90); do
    if "${compose[@]}" exec -T sharelatex node -e \
      "fetch('http://127.0.0.1/status').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))" \
      > /dev/null 2>&1; then
      return 0
    fi
    sleep 5
  done
  echo "the app did not start" >&2
  "${compose[@]}" logs --tail=100 sharelatex >&2
  return 1
}

failed=0
"${compose[@]}" up -d mongo redis provider sharelatex
app_ready
"${compose[@]}" exec -T -w /overleaf/services/web sharelatex \
  node google-signin-test/provision.mjs < "$WORK/local-accounts.txt" | tee "$WORK/logs/provision.log"
if ! "${compose[@]}" run --rm -T runner 2>&1 | tee "$WORK/logs/test.log"; then
  failed=1
fi

# ---- no password, client secret, token or authorization code in any log
"${compose[@]}" logs --no-color > "$WORK/logs/containers.log" 2>&1
"${compose[@]}" exec -T sharelatex sh -c 'cat /var/log/overleaf/*.log' > "$WORK/logs/app.log"
"${compose[@]}" exec -T sharelatex cat /var/log/nginx/error.log > "$WORK/logs/nginx-error.log"
"${compose[@]}" exec -T sharelatex cat /var/log/nginx/access.log > "$WORK/logs/nginx-access.log"

# leaks FILE LOG...: how many of FILE's lines appear in the logs
leaks() {
  local found=0 value list=$1
  shift
  while IFS= read -r value; do
    [ -n "$value" ] || continue
    printf '%s\n' "$value" > "$WORK/needle"
    if grep -F -q -f "$WORK/needle" "$@"; then found=$((found + 1)); fi
  done < "$list"
  rm -f "$WORK/needle"
  echo "$found"
}

{
  cut -d' ' -f2 "$WORK/local-accounts.txt"
  sed -n 's/^OVERLEAF_OIDC_CLIENT_SECRET=//p' "$WORK/google.env"
  sed -n 's/^OVERLEAF_[A-Z_]*_SECRET=//p' "$WORK/secrets.env"
} > "$WORK/secret-values"
# google-signin.test.mjs writes these two lists when it ends
for list in issued-tokens.txt issued-codes.txt; do
  if [ ! -s "$WORK/$list" ]; then
    echo "== logs: no $list to check"
    failed=1
    touch "$WORK/$list"
  fi
done
cat "$WORK/issued-tokens.txt" >> "$WORK/secret-values"
# The one place a code may appear is nginx's access log: the browser brings it
# back in the query of /oidc/login/callback, and that log keeps whole request
# lines. It works once, only with the client secret, and is spent within that
# same request. Every other log is checked for codes; secrets and tokens are
# checked in the access log too.
other_logs=()
for log in "$WORK"/logs/*.log; do
  [ "$log" = "$WORK/logs/nginx-access.log" ] || other_logs+=("$log")
done
leaked=$(leaks "$WORK/secret-values" "$WORK"/logs/*.log)
leaked_codes=$(leaks "$WORK/issued-codes.txt" "${other_logs[@]}")
log_lines=$(cat "$WORK"/logs/*.log | wc -l)
echo "== logs: $(wc -l < "$WORK/secret-values") passwords, secrets and tokens and $(wc -l < "$WORK/issued-codes.txt") codes checked in $log_lines log lines; found: $leaked and $leaked_codes"
[ "$leaked" = 0 ] && [ "$leaked_codes" = 0 ] || failed=1

if [ "$failed" = 0 ]; then echo "== Google sign-in integration: passed"; else echo "== Google sign-in integration: FAILED"; fi
exit "$failed"
