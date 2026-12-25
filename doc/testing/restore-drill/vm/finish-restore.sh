#!/bin/bash
# Inside the replacement host, as root, once the restored portal has been
# checked: updates, schedules and a first backup of its own, the last step of
# "Restoring onto a replacement host". The hold keeps the version that was
# restored until somebody lifts it with deploy.py --resume.
set -euo pipefail
R=/srv/iitmandi-latex
account=$(sed -n 's/^User=//p' /etc/systemd/system/iitmandi-latex-deploy.service)
cd "$R"
sudo -u "$account" -H python3 deploy.py --hold "restored from a backup; lift it once the site is checked"
systemctl enable --now iitmandi-latex-deploy.timer
sudo -u "$account" -H python3 operations/install-cron.py
sudo -u "$account" -H python3 operations/job.py backup > /tmp/first-backup.txt
sudo cat "$R/operations/backup-attempt.json"
