#!/bin/bash
# Inside a new Ubuntu machine, as root: what a host needs before the portal can
# be installed or restored on it, as "Restoring onto a replacement host" in
# deploy/server/operations/README.md lists it. None of it is in a snapshot.
# /work/server holds this repository's deploy/server.
set -euo pipefail
R=/srv/iitmandi-latex
UNIT=/work/server/iitmandi-latex-deploy.service
export DEBIAN_FRONTEND=noninteractive
# The package manager's own updates would only get in the way of the timings;
# they are back after the next boot.
systemctl stop apt-daily.timer apt-daily-upgrade.timer
apt-get -o DPkg::Lock::Timeout=300 -qq update
apt-get -o DPkg::Lock::Timeout=300 -qq install docker.io docker-compose-v2 git curl python3 cron > /dev/null
systemctl is-enabled docker cron

account=$(sed -n 's/^User=//p' "$UNIT")
useradd --create-home --shell /bin/bash --groups docker "$account"
install -d -o "$account" -g "$account" "$R" "$R/data" "$R/deploy" "$R/backups"
install -d -o "$account" -g "$account" -m 700 "$R/compose" "$R/operations"
install -o "$account" -g "$account" -m 644 /work/server/deploy.py "$R/deploy.py"
for file in backup verify-backup job monitor install-cron; do
  install -o "$account" -g "$account" -m 644 "/work/server/operations/$file.py" "$R/operations/"
done
install -m 644 "$UNIT" "${UNIT%.service}.timer" /etc/systemd/system/
systemctl daemon-reload
echo "time zone $(timedatectl show -p Timezone --value); $(docker --version); $(docker compose version); image store $(docker info -f '{{.Driver}}'); $(df -h --output=avail / | tail -n 1 | tr -d ' ') free"
