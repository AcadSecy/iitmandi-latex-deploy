#!/bin/sh
# Inside drill host B (empty /srv, images already present): restore one
# operations/backup.py snapshot, following deploy/server/operations/README.md
# "For real disaster recovery", and time each step.
#   sh restore.sh SNAPSHOT-NAME http://127.0.0.1:18024
set -eu
NAME=${1:?snapshot name}
PUBLIC_URL=${2:?public URL of host B}
R=/srv/iitmandi-latex
SNAP=$R/backups/restore/$NAME
LOG=/work/evidence/restore-timings.txt
apk add --no-cache -q python3 curl >/dev/null
T0=$(date +%s)
mark() { printf '%s  +%4ss  %s\n' "$(date -u +%H:%M:%SZ)" "$(( $(date +%s) - T0 ))" "$*" | tee -a "$LOG"; }
: > "$LOG"
mark "start: snapshot $NAME is on host B; $R has no compose or data"

# 1. Snapshot integrity, against the hashes backup.py recorded
cd "$SNAP"
python3 - <<'EOF'
import hashlib, json
m = json.load(open("manifest.json"))
for name, digest in m["sha256"].items():
    h = hashlib.sha256()
    with open(name, "rb") as f:
        for b in iter(lambda: f.read(1 << 20), b""):
            h.update(b)
    assert h.hexdigest() == digest, name
print("hashes ok:", ", ".join(sorted(m["sha256"])), "| image", m["image"].split(":")[-1][:12])
EOF
mark "1 snapshot hashes match manifest.json"

# 2. Compose configuration, as root, by name. The init script must be readable
#    by mongo (uid 999) on an empty data directory (#166).
mkdir -p "$R/data" "$R/deploy" "$R/operations"
tar -xpzf "$SNAP/compose.tar.gz" -C "$R"
stat -c '%a %n' "$R/compose/mongodb-init-replica-set.js"
chmod 644 "$R/compose/mongodb-init-replica-set.js"
# New host, new address: the only setting that differs from host A.
printf 'OVERLEAF_SITE_URL=%s\n' "$PUBLIC_URL" > "$R/compose/site-url.env"
chmod 600 "$R/compose/site-url.env"
mark "2 compose restored; init script set 0644; site URL set for host B"

# 3. App files with numeric ownership (www-data 33)
mkdir -p "$R/data/app"
tar -xpzf "$SNAP/app.tar.gz" --numeric-owner -C "$R/data/app"
files=$(find "$R/data/app" -type f | wc -l)
bytes=$(du -sb "$R/data/app" | cut -f1)
mark "3 app files restored: $files files, $bytes bytes"

# 4a. What the staging README says for Redis: dump.rdb into a fresh directory,
#     then the service as configured (--appendonly yes). Checked on a copy.
mkdir -p /tmp/redis-as-readme
cp "$SNAP/redis.rdb" /tmp/redis-as-readme/dump.rdb
docker run -d --name redis-as-readme --network none -v /tmp/redis-as-readme:/data \
  redis:7.4-alpine redis-server --appendonly yes --appendfsync everysec >/dev/null
for i in $(seq 1 20); do docker exec redis-as-readme redis-cli PING >/dev/null 2>&1 && break; sleep 0.5; done
mark "4a staging README way (dump.rdb + --appendonly yes): $(docker exec redis-as-readme redis-cli DBSIZE) keys"
docker rm -f redis-as-readme >/dev/null
rm -rf /tmp/redis-as-readme

# 4b. Load the RDB with AOF off, then write the AOF the service will read.
mkdir -p "$R/data/redis"
cp "$SNAP/redis.rdb" "$R/data/redis/dump.rdb"
docker run -d --name redis-load --network none -v "$R/data/redis:/data" \
  redis:7.4-alpine redis-server --appendonly no >/dev/null
for i in $(seq 1 20); do docker exec redis-load redis-cli PING >/dev/null 2>&1 && break; sleep 0.5; done
keys=$(docker exec redis-load redis-cli DBSIZE)
docker exec redis-load redis-cli CONFIG SET appendonly yes >/dev/null
for i in $(seq 1 60); do
  docker exec redis-load redis-cli INFO persistence | grep -q 'aof_rewrite_in_progress:0' \
    && docker exec redis-load redis-cli INFO persistence | grep -q 'aof_rewrite_scheduled:0' \
    && docker exec redis-load redis-cli INFO persistence | grep -q 'aof_enabled:1' && break
  sleep 0.5
done
docker exec redis-load redis-cli SHUTDOWN >/dev/null 2>&1 || true
docker rm -f redis-load >/dev/null 2>&1 || true
mark "4b redis loaded with AOF off ($keys keys), AOF written: $(ls "$R/data/redis/appendonlydir" | tr '\n' ' ')"

# 5. MongoDB: empty replica set from the compose file, then the dump with its oplog
cd "$R/compose"
docker compose up -d mongo 2>&1 | tail -n 1
for i in $(seq 1 90); do
  [ "$(docker inspect -f '{{.State.Health.Status}}' iitmandi-latex-mongo)" = healthy ] && break
  sleep 2
done
mark "5a mongo healthy (replica set primary): $(docker inspect -f '{{.State.Health.Status}} restarts={{.RestartCount}}' iitmandi-latex-mongo)"
docker exec -i iitmandi-latex-mongo mongorestore --quiet --drop --oplogReplay --gzip --archive < "$SNAP/mongo.archive.gz"
counts=$(docker exec iitmandi-latex-mongo mongosh --quiet sharelatex --eval \
  'print(JSON.stringify({users:db.users.countDocuments({}),projects:db.projects.countDocuments({}),docs:db.docs.countDocuments({})}))')
mark "5b mongorestore done: restored $counts, snapshot $(cat "$SNAP/counts.json")"

# 6. Redis, LDAP and the app with the snapshot's image and compile-image alias
docker compose up -d 2>&1 | tail -n 1
for i in $(seq 1 120); do
  curl -fsS -o /dev/null http://127.0.0.1:8080/status && break
  sleep 2
done
mark "6 app /status: $(curl -fsS http://127.0.0.1:8080/status) | redis keys $(docker exec iitmandi-latex-redis redis-cli DBSIZE)"
echo "restore elapsed: $(( $(date +%s) - T0 ))s" | tee -a "$LOG"
