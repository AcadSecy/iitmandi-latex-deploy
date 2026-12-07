#!/bin/bash
# Campus LDAP sign-in and account isolation, end to end, against an app image:
#
#   bash deploy/server/campus-ldap-test/run.sh IMAGE
#
# Starts a disposable stack (compose.yml): the image with the server's
# settings, MongoDB, Redis, the test directory (glauth, as on the server) and a
# synthetic campus directory that serves LDAPS with a test CA. Nothing is
# published on the host and the stack's network has no route out. Then runs
# campus-ldap.test.mjs in three phases against one database: campus LDAP off,
# on, and removed again. Last, it reads every container log and the app's own
# logs for any password or credential the run used. Removes the stack on exit.
#
# Every password and credential is made for the run and kept in a private
# working directory (CAMPUS_TEST_WORK, default a new temporary one that is
# removed on exit). None is printed.
#
# Optional settings:
#   CAMPUS_TEST_PROJECT           compose project name (campus-ldap-test)
#   CAMPUS_TEST_CPUS              CPUs per container (2)
#   CAMPUS_TEST_COMPOSE_OVERRIDE  an extra compose file, for example one that
#                                 mounts changed source files into an older image
#   CAMPUS_TEST_WORK              working directory to use and keep
#   CAMPUS_TEST_KEEP=1            leave the stack and the working directory
set -euo pipefail

IMAGE=${1:?usage: run.sh IMAGE}
HERE=$(cd "$(dirname "$0")" && pwd)
export CAMPUS_TEST_IMAGE=$IMAGE
# A working directory this script makes is removed on exit; one the caller
# names is kept.
own_work=0
if [ -z "${CAMPUS_TEST_WORK:-}" ]; then
  CAMPUS_TEST_WORK=$(mktemp -d)
  own_work=1
fi
export CAMPUS_TEST_WORK
export CAMPUS_TEST_UID=${CAMPUS_TEST_UID:-$(id -u)}
export CAMPUS_TEST_GID=${CAMPUS_TEST_GID:-$(id -g)}
WORK=$CAMPUS_TEST_WORK
PROJECT=${CAMPUS_TEST_PROJECT:-campus-ldap-test}
compose=(docker compose -p "$PROJECT" -f "$HERE/compose.yml")
if [ -n "${CAMPUS_TEST_COMPOSE_OVERRIDE:-}" ]; then
  compose+=(-f "$CAMPUS_TEST_COMPOSE_OVERRIDE")
fi

cleanup() {
  if [ "${CAMPUS_TEST_KEEP:-}" != 1 ]; then
    "${compose[@]}" --profile test down -v --remove-orphans > /dev/null 2>&1 || true
    # It holds the test CA key, the run's passwords, state.json and the logs
    if [ "$own_work" = 1 ]; then rm -rf "$WORK"; fi
  fi
}
trap cleanup EXIT

mkdir -p "$WORK/certs" "$WORK/logs"
chmod 700 "$WORK"
rand() { openssl rand -base64 24 | tr -d '/+=' | cut -c1-20; }

# ---- certificates: a test CA, the directory's own certificate, a self-signed
# one and a CA-signed one for another host name
(
  cd "$WORK/certs"
  openssl req -x509 -newkey rsa:2048 -nodes -days 2 -subj "/CN=Campus LDAP test CA" \
    -addext basicConstraints=critical,CA:TRUE -addext keyUsage=critical,keyCertSign,cRLSign \
    -keyout ca-key.pem -out ca.pem 2> /dev/null
  leaf() { # NAME HOST SIGNER(ca|self)
    openssl req -newkey rsa:2048 -nodes -subj "/CN=$2" -keyout "$1-key.pem" -out "$1.csr" 2> /dev/null
    printf 'subjectAltName=DNS:%s\nextendedKeyUsage=serverAuth\n' "$2" > "$1.ext"
    if [ "$3" = ca ]; then
      openssl x509 -req -in "$1.csr" -CA ca.pem -CAkey ca-key.pem -CAcreateserial -days 2 \
        -extfile "$1.ext" -out "$1.pem" 2> /dev/null
    else
      openssl x509 -req -in "$1.csr" -signkey "$1-key.pem" -days 2 -extfile "$1.ext" -out "$1.pem" 2> /dev/null
    fi
  }
  leaf trusted campus-directory ca
  leaf untrusted campus-directory self
  leaf wronghost directory.example.test ca
  chmod 644 ca.pem
)

# ---- the test directory, made as on the server by ldap-users.sh: b00002 is in
# it but not on the allowlist; latex-admin has the admin attribute set below
cp "$HERE/../../pi/ldap-users.sh" "$WORK/ldap-users.sh"
users=()
for user in b00001 b00010 b00020 b00030 latex-admin; do users+=("$user=$(rand)"); done
(cd "$WORK" && PASSWORDS_FILE="$WORK/ldap-users.txt" EXTRA_USERS="b00002=$(rand)" \
  bash ldap-users.sh "${users[@]}" > /dev/null)

# ---- local password accounts (provision.mjs)
{
  echo "local-staff@iitmandi.ac.in $(rand)"
  echo "alias-owner@example.test $(rand) secondary=alias@students.iitmandi.ac.in"
  echo "dcs-admin@iitmandi.ac.in $(rand) admin"
  echo "visitor@example.test $(rand)"
  echo "null-field@example.test $(rand)"
} > "$WORK/local-accounts.txt"

bind_password=$(rand)
printf 'OVERLEAF_INVITE_TOKEN_SECRET=%s\nOVERLEAF_SESSION_SECRET=%s\n' "$(rand)$(rand)" "$(rand)$(rand)" > "$WORK/secrets.env"
printf 'CAMPUS_BIND_DN=uid=latex-search,ou=services,dc=iitmandi,dc=ac,dc=in\nCAMPUS_BIND_PASSWORD=%s\n' \
  "$bind_password" > "$WORK/directory.env"
# The test directory's admin mapping, so the campus checks can show it is ignored
printf 'OVERLEAF_LDAP_IS_ADMIN_ATT=givenName\nOVERLEAF_LDAP_IS_ADMIN_ATT_VALUE=latex-admin\n' > "$WORK/test.env"
campus_on() {
  cat <<EOF
OVERLEAF_CAMPUS_LDAP_URL=ldaps://campus-directory:636
OVERLEAF_CAMPUS_LDAP_STARTTLS=false
OVERLEAF_CAMPUS_LDAP_SEARCH_BASE=dc=iitmandi,dc=ac,dc=in
OVERLEAF_CAMPUS_LDAP_SEARCH_FILTER=(|(uid={{username}})(mail={{username}}))
OVERLEAF_CAMPUS_LDAP_BIND_DN=uid=latex-search,ou=services,dc=iitmandi,dc=ac,dc=in
OVERLEAF_CAMPUS_LDAP_BIND_CREDENTIALS=$bind_password
OVERLEAF_CAMPUS_LDAP_CA_PATH=/etc/campus-ldap/ca.pem
EOF
}
echo "# campus LDAP not configured" > "$WORK/campus.env"
rm -f "$WORK/state.json"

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
phase() { # off|on|rollback
  echo "== phase: campus LDAP $1"
  "${compose[@]}" up -d --force-recreate sharelatex
  app_ready
  if [ "$1" = off ]; then
    "${compose[@]}" exec -T -w /overleaf/services/web sharelatex \
      node campus-ldap-test/provision.mjs < "$WORK/local-accounts.txt" | tee "$WORK/logs/provision.log"
  fi
  if ! "${compose[@]}" run --rm -T -e CAMPUS_PHASE="$1" runner 2>&1 | tee "$WORK/logs/test-$1.log"; then
    failed=1
  fi
}

"${compose[@]}" up -d mongo redis ldap campus-directory
phase off
campus_on > "$WORK/campus.env"
phase on
echo "# campus LDAP removed again" > "$WORK/campus.env"
phase rollback

# ---- no password or credential in any log
"${compose[@]}" logs --no-color > "$WORK/logs/containers.log" 2>&1
"${compose[@]}" exec -T sharelatex sh -c 'cat /var/log/overleaf/*.log /var/log/nginx/*.log 2> /dev/null' \
  > "$WORK/logs/app.log" || true
{
  cut -d' ' -f2 "$WORK/local-accounts.txt"
  cut -d' ' -f2 "$WORK/ldap-users.txt"
  sed -n 's/^OVERLEAF_LDAP_BIND_CREDENTIALS=//p' "$WORK/ldap.env"
  echo "$bind_password"
  sed -n 's/^OVERLEAF_[A-Z_]*_SECRET=//p' "$WORK/secrets.env"
  python3 -c 'import json, sys; print("\n".join(e["password"] for e in json.load(open(sys.argv[1]))["campus"].values()))' \
    "$WORK/state.json"
} | sed '/^$/d' > "$WORK/secret-values"
checked=0
leaked=0
while IFS= read -r value; do
  checked=$((checked + 1))
  printf '%s\n' "$value" > "$WORK/needle"
  if grep -F -q -f "$WORK/needle" "$WORK"/logs/*.log; then leaked=$((leaked + 1)); fi
done < "$WORK/secret-values"
rm -f "$WORK/needle"
log_lines=$(cat "$WORK"/logs/*.log | wc -l)
echo "== logs: $checked passwords and credentials checked in $log_lines log lines; found: $leaked"
failures_logged=$(grep -c 'Campus LDAP sign-in failed' "$WORK/logs/app.log" || true)
echo "== web log: $failures_logged campus sign-in failures logged"
[ "$leaked" = 0 ] || failed=1

if [ "$failed" = 0 ]; then echo "== campus LDAP integration: passed"; else echo "== campus LDAP integration: FAILED"; fi
exit "$failed"
