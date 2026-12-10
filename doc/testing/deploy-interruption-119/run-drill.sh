#!/bin/bash
# One full drill: a fresh project, two browser sessions, observers, and a
# deploy.py-style container replacement started on the browser driver's signal.
# Usage: run-drill.sh <new-image> <label>    Output: out/<label>/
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
PW="docker run --rm --network host --cpus 6 --memory 4g --shm-size 1g -e DRILL_APP=$APP
    -v $O:/work -v $R/secrets:/secrets:ro -v $R/drill.py:/drill.py:ro $NAME/pw:1.52"

$PW python3 -u /drill.py setup > "$O/setup.log" 2>&1 || { echo "setup failed" >> "$O/runner.log"; exit 1; }
PROJECT=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['project'])" "$O/state.json")
echo "project $PROJECT" >> "$O/runner.log"
# Share the synthetic project with the second account (disposable database only).
docker exec -e PID="$PROJECT" "$NAME-mongo" mongosh --quiet sharelatex --eval '
const p = db.projects.findOne({_id: ObjectId(process.env.PID)})
const b = db.users.findOne({_id: {$ne: p.owner_ref}})
print("shared with second account: " + db.projects.updateOne({_id: p._id}, {$addToSet: {collaberator_refs: b._id}}).modifiedCount)' >> "$O/runner.log"

start_watchers "$PROJECT"
tail_app old
# Deploy when the driver writes $O/go (both sessions ready, B offline, A compiling).
( while [ ! -f "$O/go" ]; do sleep 0.1; done
  echo "$(stamp) go seen" > "$O/deploy.txt"
  deploy_to "$NEW"
  tail_app new ) &
echo $! >> "$O/pids"

$PW python3 -u /drill.py run > "$O/driver.log" 2>&1
echo "driver exit $?" >> "$O/runner.log"
sleep 20
stop_observers >> "$O/runner.log" 2>&1
echo "done $(date -u +%FT%TZ)" >> "$O/runner.log"
