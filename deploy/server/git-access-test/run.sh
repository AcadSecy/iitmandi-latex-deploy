#!/bin/bash
# Git access, end to end, against an app image and the Git image built with it:
#
#   bash deploy/server/git-access-test/run.sh IMAGE
#
# IMAGE-git is the Git service. Starts a disposable stack (compose.yml): the
# app with the server's settings, MongoDB and Redis, nothing published on the
# host and no route out. Checks first that there is no trace of Git access,
# then switches it on with ../git-access.yml, as the server does (git.yml),
# and runs git-access.test.mjs with a real git. Last it checks what the Git
# service can reach, and that no token or password is in any log. Removes the
# stack on exit.
#
# Passwords and tokens are made for the run and kept in a private temporary
# directory. None is printed.
#
# Optional settings:
#   GIT_TEST_PROJECT           compose project name (git-access-test)
#   GIT_TEST_CPUS              CPUs of the app (2)
#   GIT_TEST_COMPOSE_OVERRIDE  an extra compose file, for example one that
#                              mounts changed source files into an older image
#   GIT_TEST_KEEP=1            leave the stack and the working directory
set -euo pipefail

export LATEX_IMAGE=${1:?usage: run.sh IMAGE}
HERE=$(cd "$(dirname "$0")" && pwd)
GIT_TEST_WORK=$(mktemp -d)
export GIT_TEST_WORK
export GIT_TEST_UID=${GIT_TEST_UID:-$(id -u)}
export GIT_TEST_GID=${GIT_TEST_GID:-$(id -g)}
WORK=$GIT_TEST_WORK
PROJECT=${GIT_TEST_PROJECT:-git-access-test}
base=(docker compose -p "$PROJECT" -f "$HERE/compose.yml")
compose=("${base[@]}" -f "$HERE/git.yml")
if [ -n "${GIT_TEST_COMPOSE_OVERRIDE:-}" ]; then
  base+=(-f "$GIT_TEST_COMPOSE_OVERRIDE")
  compose+=(-f "$GIT_TEST_COMPOSE_OVERRIDE")
fi

cleanup() {
  if [ "${GIT_TEST_KEEP:-}" = 1 ]; then
    echo "kept: project $PROJECT, $WORK"
  else
    "${compose[@]}" --profile test down -v --remove-orphans > /dev/null 2>&1 || true
    rm -rf "$WORK" 2> /dev/null \
      || docker run --rm -v "$WORK:/work" --entrypoint sh "$LATEX_IMAGE" -c 'rm -rf /work/*' || true
    rm -rf "$WORK"
  fi
}
trap cleanup EXIT

chmod 700 "$WORK"
mkdir "$WORK/logs"
rand() { openssl rand -base64 24 | tr -d '/+=' | cut -c1-20; }
printf 'OVERLEAF_INVITE_TOKEN_SECRET=%s\nOVERLEAF_SESSION_SECRET=%s\n' "$(rand)$(rand)" "$(rand)$(rand)" > "$WORK/secrets.env"
for who in asha ravi meera vikram; do
  echo "$who@example.test $(rand)"
done > "$WORK/accounts.txt"

app_ready() {
  for _ in $(seq 1 90); do
    if "${base[@]}" exec -T sharelatex curl -sf -o /dev/null http://127.0.0.1/status; then
      return 0
    fi
    sleep 5
  done
  echo "the app did not start" >&2
  "${base[@]}" logs --tail=100 sharelatex >&2
  return 1
}

failed=0
ok() { echo "ok: $1"; }
fail() { echo "FAIL: $1"; failed=1; }

echo "== Git access off"
"${base[@]}" up -d mongo redis sharelatex
app_ready
"${base[@]}" exec -T -w /overleaf/services/web sharelatex \
  node provision-accounts/provision.mjs < "$WORK/accounts.txt"
if GIT_TEST_SWITCH=off "${base[@]}" run --rm -T runner 2>&1 | tee "$WORK/logs/off.log"; then
  ok "with Git access off"
else
  fail "with Git access off"
fi
if [ -z "$("${compose[@]}" ps --all --quiet git)" ]; then
  ok "no Git service while off"
else
  fail "a Git service although it is off"
fi

echo "== Git access on"
"${compose[@]}" up -d sharelatex git
app_ready
health=""
for _ in $(seq 1 30); do
  git_id=$("${compose[@]}" ps --quiet git || true)
  health=$([ -n "$git_id" ] && docker inspect -f '{{.State.Health.Status}}' "$git_id" 2> /dev/null || true)
  [ "$health" = healthy ] && break
  sleep 3
done
if [ "$health" = healthy ]; then
  ok "the Git service is healthy"
else
  fail "the Git service is ${health:-missing}"
fi
if GIT_TEST_SWITCH=on "${compose[@]}" run --rm -T runner 2>&1 | tee "$WORK/logs/on.log"; then
  ok "with Git access on"
else
  fail "with Git access on"
fi

echo "== What the Git service can reach"
in_git() { "${compose[@]}" exec -T git "$@"; }
if in_git wget -q -T 5 -O /dev/null http://sharelatex/status; then
  ok "it reaches the app"
else
  fail "it does not reach the app"
fi
mongo_ip=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' "$("${compose[@]}" ps --quiet mongo)" 2> /dev/null | cut -d' ' -f1 || true)
if [ -z "$mongo_ip" ]; then fail "could not read mongo IP"; fi
for address in mongo:27017 redis:6379 ${mongo_ip:+"${mongo_ip}:27017"} 1.1.1.1:443; do
  if in_git nc -z -w 3 "${address%:*}" "${address##*:}" 2> /dev/null; then
    fail "it reaches $address"
  else
    ok "it cannot reach $address"
  fi
done
java_users=$(in_git ps -eo user=,comm= | awk '$2 == "java" {print $1}' || true)
if [ -n "$java_users" ] && [ "$(printf '%s\n' "$java_users" | sort -u)" = node ]; then
  ok "it runs as node"
else
  fail "it does not run as node (found: ${java_users:-none})"
fi

echo "== Logs"
# The clean-up jobs log in to the web service. Cron runs them only at some
# minutes of the hour, so run them here to have their lines in the logs
jobs=$("${compose[@]}" exec -T sharelatex sh -c '
  for job in deactivate-projects delete-users delete-projects retention; do
    /overleaf/cron/$job.sh 2>&1 | tee -a /var/log/overleaf/cron-$job.log
  done' || true)
if [ "$(printf '%s\n' "$jobs" | grep -c '^HTTP 2')" = 4 ]; then
  ok "the four clean-up jobs run"
else
  fail "a clean-up job does not run"
  printf '%s\n' "$jobs" | tail -n 40
fi
"${compose[@]}" logs --no-color > "$WORK/logs/containers.log" 2>&1 || true
"${compose[@]}" exec -T sharelatex sh -c 'cat /var/log/overleaf/*.log' > "$WORK/logs/app.log" 2>&1 || true
"${compose[@]}" exec -T sharelatex sh -c 'cat /var/log/nginx/*.log' > "$WORK/logs/nginx.log" 2>&1 || true
if grep -q 'GET /git/' "$WORK/logs/nginx.log"; then
  ok "nginx logged the Git requests"
else
  fail "nginx did not log the Git requests"
fi
# Tokens as they are, and as git sends them. git-access.test.mjs writes the list
if [ ! -s "$WORK/tokens.txt" ]; then
  fail "no list of tokens to look for"
elif [ ! -r "$WORK/tokens.txt" ]; then
  fail "tokens.txt is not readable"
else
  ok "list of tokens recorded"
fi
: > "$WORK/secret-values"
if [ -r "$WORK/tokens.txt" ]; then
  cat "$WORK/tokens.txt" >> "$WORK/secret-values"
fi
cut -d' ' -f2 "$WORK/accounts.txt" >> "$WORK/secret-values"
leaked=0
while IFS= read -r value; do
  [ -n "$value" ] || continue
  printf '%s\n' "$value" > "$WORK/needle"
  if grep -F -q -f "$WORK/needle" "$WORK"/logs/*.log; then leaked=$((leaked + 1)); fi
done < "$WORK/secret-values"
rm -f "$WORK/needle"
echo "$(wc -l < "$WORK/secret-values") tokens and passwords looked for in $(cat "$WORK"/logs/*.log | wc -l) log lines; found: $leaked"
if [ "$leaked" = 0 ]; then
  ok "no token or password in logs"
else
  fail "a token or a password is in a log"
fi
if grep -i -E 'authorization:[[:space:]]*(basic|bearer)[[:space:]]' "$WORK"/logs/*.log > /dev/null; then
  fail "an Authorization header is in a log"
  # Which line, with everything hidden that could be the secret
  grep -i -E 'authorization:[[:space:]]*(basic|bearer)[[:space:]]' "$WORK"/logs/*.log | head -n 3 |
    sed -E "s#^$WORK/logs/##; s/(basic|bearer)[[:space:]]+[^[:space:]\"',]+/\\1 ***/Ig; s/[A-Za-z0-9+\/_=-]{24,}/***/g" | cut -c1-700
else
  ok "no Authorization header in logs"
fi
if grep -E -o 'token=ey[A-Za-z0-9_-]{10}' "$WORK"/logs/*.log | head -n 3 | grep . > /dev/null; then
  fail "a download token is in a log"
else
  ok "no download token in logs"
fi

if [ "$failed" = 0 ]; then echo "== Git access: passed"; else echo "== Git access: FAILED"; fi
exit "$failed"
