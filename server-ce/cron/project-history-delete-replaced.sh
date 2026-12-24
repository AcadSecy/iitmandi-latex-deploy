#!/usr/bin/env bash

set -eu

# Every time a project's history is saved, the newest part of it is written
# again as a new file. The file it replaces, and the history of a project that
# was deleted for good, are only marked as old. This removes the ones that have
# been old for a day.

echo "--------------------------------------------"
echo "Deleting replaced parts of project histories"
echo "--------------------------------------------"
date

source /etc/container_environment.sh
source /etc/overleaf/env.sh
export NODE_CONFIG_DIR=/overleaf/services/history-v1/config
cd /overleaf/services/history-v1 && /sbin/setuser www-data node storage/tasks/delete_old_chunks.js

echo "Done deleting replaced parts of project histories"
