#!/bin/sh
# Inside drill host A: lay out /srv/iitmandi-latex as on the Institute server,
# start the server stack from this branch's deploy/server, make test accounts.
# Passwords go only to /work/secrets (0700); nothing secret is printed.
#   IMAGE=ghcr.io/...:sha PUBLIC_URL=http://127.0.0.1:18114 sh host-a-setup.sh
set -eu
: "${IMAGE:?}" "${PUBLIC_URL:?}"
apk add --no-cache -q python3 bash openssl curl coreutils >/dev/null
R=/srv/iitmandi-latex
mkdir -p "$R/compose" "$R/data" "$R/deploy" "$R/backups" "$R/operations" /work/secrets
chmod 700 /work/secrets
cd "$R/compose"
cp /work/server/docker-compose.yml /work/server/server.env /work/server/mongodb-init-replica-set.js .
cp /work/server/operations/capacity.override.yml docker-compose.override.yml
cp /work/server/operations/backup.py /work/server/operations/verify-backup.py "$R/operations/"
umask 077
printf 'OVERLEAF_INVITE_TOKEN_SECRET=%s\nOVERLEAF_SESSION_SECRET=%s\n' \
  "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > secrets.env
# Owner, a collaborator who joins by link before the backup, and one who first
# opens the link after the restore.
cp /work/pi/ldap-users.sh /tmp/ldap-users.sh
PASSWORDS_FILE=/work/secrets/ldap-users.txt bash /tmp/ldap-users.sh b00001 b00002 b00003 >/dev/null
mv /tmp/ldap.cfg /tmp/ldap.env .
printf 'OVERLEAF_SITE_URL=%s\n' "$PUBLIC_URL" > site-url.env
printf 'LATEX_IMAGE=%s\nLATEX_DATA=%s/data\nLATEX_PORT=8080\nLATEX_APP_CPUS=4\n' "$IMAGE" "$R" > .env
# Modes as on the Institute server (compose 0700, files 0600, override 0664).
# The init script must be readable by mongo (uid 999) for the first start.
chmod 700 .
chmod 600 .env docker-compose.yml server.env secrets.env site-url.env ldap.cfg ldap.env
chmod 664 docker-compose.override.yml
chmod 644 mongodb-init-replica-set.js
docker compose up -d --quiet-pull 2>&1 | tail -n 3
for i in $(seq 1 120); do
  curl -fsS -o /dev/null http://127.0.0.1:8080/status && break
  sleep 5
done
curl -fsS http://127.0.0.1:8080/status
# deploy.py leaves it 0600 on the Institute server today (#166); keep that state
# so the snapshot carries what a real one would.
chmod 600 mongodb-init-replica-set.js
PASSWORD=$(openssl rand -hex 12)
printf 'admin@iitmandi-latex.test %s\n' "$PASSWORD" > /work/secrets/admin.txt
PASSWORD="$PASSWORD" bash /work/pi/create-admin.sh admin@iitmandi-latex.test >/dev/null
echo "host A ready"
