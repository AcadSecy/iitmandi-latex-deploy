#!/bin/bash
# Replace the app container with nobody connected, recording the same timeline.
# Usage: quiet.sh <new-image> <label>    Output: out/<label>/
set -u
. "$(dirname "$0")/lib.sh"
NEW=$1
O=$R/out/$2
[ -e "$O" ] && { echo "$O already exists" >&2; exit 1; }
mkdir -p "$O"
avail=$(free -g | awk '/^Mem:/ {print $7}')
echo "available memory ${avail} GiB" > "$O/runner.log"
[ "$avail" -ge 15 ] || { echo "less than 15 GiB available; not started" | tee -a "$O/runner.log"; exit 1; }
echo "old image $(docker inspect -f '{{.Config.Image}}' "$APP")" >> "$O/runner.log"
echo "new image $NEW" >> "$O/runner.log"

start_watchers
tail_app old
sleep 5
stamp > "$O/go"
echo "$(stamp) go" > "$O/deploy.txt"
deploy_to "$NEW"
tail_app new
# Wait until the new container's compile service answers, then a little longer.
for _ in $(seq 1 300); do
  tail -1 "$O/clsi-probe.txt" | grep -q " 200 " && break
  sleep 1
done
sleep 10
stop_observers >> "$O/runner.log" 2>&1
echo "done $(date -u +%FT%TZ)" >> "$O/runner.log"
