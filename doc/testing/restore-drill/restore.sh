#!/bin/sh
# On the drill's replacement host, as root: restore one operations/backup.py
# snapshot, following "Restoring onto a replacement host" in
# deploy/server/operations/README.md (the step numbers are the same), and time
# each step. The snapshot is in backups/restore; images that the host does not
# have yet are pulled. Nothing secret is printed.
#   sh restore.sh SNAPSHOT-NAME http://127.0.0.1:18024
set -eu
NAME=${1:?snapshot name}
PUBLIC_URL=${2:?public URL of the replacement host}
R=/srv/iitmandi-latex
SNAP=$R/backups/restore/$NAME
LOG=${LOG:-/work/evidence/restore-timings.txt}
UNIT=/etc/systemd/system/iitmandi-latex-deploy.service
if command -v apk >/dev/null; then apk add --no-cache -q python3 curl >/dev/null; fi
T0=$(date +%s)
mark() { printf '%s  +%4ss  %s\n' "$(date -u +%H:%M:%SZ)" "$(( $(date +%s) - T0 ))" "$*" | tee -a "$LOG"; }
mkdir -p "$(dirname "$LOG")"
: > "$LOG"
[ ! -e "$R/compose/.env" ] && [ ! -e "$R/data/mongo" ] || { echo "$R already has a portal" >&2; exit 1; }
mark "start: snapshot $NAME is on the new host; $R has no configuration or data"

# 2. Snapshot integrity, against the hashes backup.py recorded
cd "$SNAP"
python3 - <<'PY'
import hashlib, json
m = json.load(open("manifest.json"))
for name, digest in m["sha256"].items():
    h = hashlib.sha256()
    with open(name, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    assert h.hexdigest() == digest, name
print("hashes ok:", ", ".join(sorted(m["sha256"])), "| image", m["image"].split(":")[-1][:12])
PY
mark "2 snapshot hashes match manifest.json"

# 3. Images: none is in the snapshot
have() { docker image inspect "$1" >/dev/null 2>&1; }
saved() { tar -xzOf compose.tar.gz "compose/$1"; }
image=$(python3 -c 'import json; print(json.load(open("manifest.json"))["image"])')
have "$image" || docker pull -q "$image"
mark "3 app image is there"
alias=$(saved server.env | sed -n 's/^TEX_LIVE_DOCKER_IMAGE=//p')
if ! have "$alias"; then
  base=$(docker image inspect -f '{{index .Config.Labels "org.iitmandi.compile-image"}}' "$image")
  docker pull -q "$base"
  docker tag "$base" "$alias"
fi
mark "3 compile image is there as $alias"
for other in $(saved docker-compose.yml | sed -n 's/^ *image: *\([a-z].*\)$/\1/p'); do
  have "$other" || docker pull -q "$other"
done
mark "3 mongo, redis and glauth images are there"

# 4. Compose configuration, as root, by name. The init script must be readable
#    by mongo (uid 999) on an empty data directory (#166).
tar -xpzf compose.tar.gz -C "$R"
# New host, new address; on a host with fewer than 8 CPUs, also lower LATEX_APP_CPUS in .env
printf 'OVERLEAF_SITE_URL=%s\n' "$PUBLIC_URL" > "$R/compose/site-url.env"
if [ -f "$UNIT" ]; then
  python3 "$R/operations/verify-backup.py" --config "$R/compose"
else # the nested-Docker hosts have no systemd
  chmod 644 "$R/compose/mongodb-init-replica-set.js"
fi
mark "4 configuration restored and checked; site address set for the new host"

# 5. App files with numeric ownership (www-data 33)
mkdir -p "$R/data/app"
tar -xpzf app.tar.gz --numeric-owner -C "$R/data/app"
files=$(find "$R/data/app" -type f | wc -l)
bytes=$(du -sb "$R/data/app" | cut -f1)
mark "5 app files restored: $files files, $bytes bytes"

# 6. Load the RDB with AOF off, then write the AOF the service will read
mkdir -p "$R/data/redis"
cp redis.rdb "$R/data/redis/dump.rdb"
docker run -d --name redis-load --network none -v "$R/data/redis:/data" \
  redis:7.4-alpine redis-server --appendonly no >/dev/null
for _ in $(seq 1 60); do [ "$(docker exec redis-load redis-cli PING 2>/dev/null)" = PONG ] && break; sleep 0.5; done
keys=$(docker exec redis-load redis-cli DBSIZE)
docker exec redis-load redis-cli CONFIG SET appendonly yes >/dev/null
for _ in $(seq 1 60); do
  state=$(docker exec redis-load redis-cli INFO persistence)
  echo "$state" | grep -q 'aof_rewrite_in_progress:0' && echo "$state" | grep -q 'aof_rewrite_scheduled:0' \
    && echo "$state" | grep -q 'aof_enabled:1' && break
  sleep 0.5
done
docker exec redis-load redis-cli SHUTDOWN >/dev/null 2>&1 || true
docker rm -f redis-load >/dev/null 2>&1 || true
mark "6 redis loaded with AOF off ($keys keys), AOF written: $(ls "$R/data/redis/appendonlydir" | tr '\n' ' ')"

# 7. MongoDB: empty replica set from the compose file, then the dump with its oplog
cd "$R/compose"
docker compose up -d mongo 2>&1 | tail -n 1
for _ in $(seq 1 90); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' iitmandi-latex-mongo)" = healthy ] && break
  sleep 2
done
mark "7 mongo healthy (replica set primary): $(docker inspect -f '{{.State.Health.Status}} restarts={{.RestartCount}}' iitmandi-latex-mongo)"
docker exec -i iitmandi-latex-mongo mongorestore --quiet --drop --oplogReplay --gzip --archive < "$SNAP/mongo.archive.gz"
counts=$(docker exec iitmandi-latex-mongo mongosh --quiet sharelatex --eval \
  'print(JSON.stringify({users:db.users.countDocuments({}),projects:db.projects.countDocuments({}),docs:db.docs.countDocuments({})}))')
saved_counts=$(cat "$SNAP/counts.json")
mark "7 mongorestore done: restored $counts, snapshot $saved_counts"
[ "$counts" = "$saved_counts" ] || { echo "the counts differ" >&2; exit 1; }

# 8. Redis, LDAP and the app with the snapshot's image and compile-image alias
docker compose up -d 2>&1 | tail -n 1
for _ in $(seq 1 240); do
  curl -fsS -o /dev/null http://127.0.0.1:8080/status 2>/dev/null && break
  sleep 1
done
mark "8 app /status: $(curl -fsS http://127.0.0.1:8080/status) | redis keys $(docker exec iitmandi-latex-redis redis-cli DBSIZE)"
echo "restore elapsed: $(( $(date +%s) - T0 ))s" | tee -a "$LOG"
