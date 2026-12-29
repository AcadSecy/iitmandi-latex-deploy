#!/usr/bin/env bash

set -eu

echo "-------------------------"
echo "Expiring deleted projects"
echo "-------------------------"
date

ENABLE_CRON_RESOURCE_DELETION=$(cat /etc/container_environment/ENABLE_CRON_RESOURCE_DELETION)

if [[ "${ENABLE_CRON_RESOURCE_DELETION:-null}" != "true" ]]; then
  echo "Skipping project expiration due to ENABLE_CRON_RESOURCE_DELETION not set to true"
  exit 0
fi

WEB_URL='http://127.0.0.1:3000'

USER=$(cat /etc/container_environment/WEB_API_USER)
PASS=$(cat /etc/container_environment/WEB_API_PASSWORD)

# not -v: it writes the login header into the log
curl --fail -X POST -sS -w "\nHTTP %{http_code}\n" -u "${USER}:${PASS}" \
  "${WEB_URL}/internal/expire-deleted-projects-after-duration"

echo "Done."
