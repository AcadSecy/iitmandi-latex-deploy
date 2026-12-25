#!/bin/bash
# Inside the drill's old host, as root, after prepare-host.sh: install the
# portal from a released image as deploy/server/README.md says ("Installation
# and migration"), make test accounts, and set the schedule up. Passwords go
# only to /work/secrets (0700); nothing secret is printed.
#   old-host.sh COMMIT http://127.0.0.1:18114
set -euo pipefail
COMMIT=${1:?released commit}
URL=${2:?public URL}
R=/srv/iitmandi-latex
IMAGE=ghcr.io/acadsecy/iitmandi-latex-server:$COMMIT
account=$(sed -n 's/^User=//p' /work/server/iitmandi-latex-deploy.service)
as() { sudo -u "$account" -H "$@"; }
install -d -m 700 /work/secrets
umask 077
cd "$R/compose"

# Steps 2 to 4 of the README: the versioned files, then the private ones
cp /work/server/docker-compose.yml /work/server/server.env /work/server/mongodb-init-replica-set.js .
cp /work/server/operations/capacity.override.yml docker-compose.override.yml
printf 'OVERLEAF_INVITE_TOKEN_SECRET=%s\nOVERLEAF_SESSION_SECRET=%s\n' \
  "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > secrets.env
# Owner, a collaborator who joins by link before the backup, and one who first
# opens the link after the restore
work=$(mktemp -d)
cp /work/pi/ldap-users.sh "$work"
PASSWORDS_FILE=/work/secrets/ldap-users.txt bash "$work/ldap-users.sh" b00001 b00002 b00003 > /dev/null
mv "$work/ldap.cfg" "$work/ldap.env" .
printf 'OVERLEAF_SITE_URL=%s\n' "$URL" > site-url.env
# LATEX_APP_CPUS: Docker refuses a limit above the machine's own number (default 8)
printf 'LATEX_IMAGE=%s\nLATEX_DATA=%s/data\nLATEX_PORT=8080\nLATEX_APP_CPUS=%s\n' "$IMAGE" "$R" "$(nproc)" > .env
chmod 600 ./* .env
chmod 644 mongodb-init-replica-set.js
chown -R "$account:" .
python3 "$R/operations/verify-backup.py" --config "$R/compose"

echo "pulling $IMAGE"
time docker pull -q "$IMAGE"
time docker pull -q "$(docker image inspect -f '{{index .Config.Labels "org.iitmandi.compile-image"}}' "$IMAGE")"

# Set the clock a quarter of an hour before the daily backup is due, before the
# portal first starts, so that the crontab line runs as it is installed.
due=$(sed -n 's/^\([0-9]*\) \([0-9]*\) \* \* \* .*job\.py backup.*/\2:\1/p' "$R/operations/install-cron.py")
target=$(($(date -u -d "today $due" +%s) - 900))
[ "$target" -gt "$(date +%s)" ] || target=$((target + 86400))
timedatectl set-ntp false
echo "clock before: $(date -u +%FT%TZ)"
date -u -s "@$target" > /dev/null
echo "clock set to: $(date -u +%FT%TZ); the daily backup is due at $due UTC"

# Step 7: the deployer installs the tested commit
cd "$R"
as python3 deploy.py --commit "$COMMIT"
curl -fsS http://127.0.0.1:8080/status
echo

# Step 9, with a hold so that the timer does not install something newer
as python3 deploy.py --hold "host drill"
systemctl enable --now iitmandi-latex-deploy.timer
as python3 operations/install-cron.py
as crontab -l

password=$(openssl rand -hex 12)
printf 'admin@iitmandi-latex.test %s\n' "$password" > /work/secrets/admin.txt
as env PASSWORD="$password" bash /work/pi/create-admin.sh admin@iitmandi-latex.test > /dev/null
echo "old host ready, clock $(date -u +%FT%TZ)"
