# Server operations

Site admins can open **Admin Panel → Capacity and usage** (`/admin/capacity`)
for read-only editor-place counts, compile occupancy/outcomes and filesystem
headroom. The same aggregate JSON is at `/admin/capacity/data`. Readings show
timestamps and stale/unavailable states; effective configuration is distinct
from measured capacity. No additional monitoring port or Docker access is
required. [Sources, limits and verification](../../../doc/testing/capacity-dashboard-52.md)
explain the single-process counters and storage coverage.

The local capacity override survives deployments because the deployer replaces
only docker-compose.yml, server.env and the replica-set init script. Install
capacity.override.yml as `/srv/iitmandi-latex/compose/docker-compose.override.yml`.
It sets 100 normal / 200 elastic editor sessions, eight active compile slots,
500 MB base / 5,000 MB flexible per-owner storage, and 15% disk reserve. It does
not create accounts or change the login allowlist. No capacity promise for 200
browsers follows from a sandbox compile benchmark.

Install these Python files in `/srv/iitmandi-latex/operations` (directory mode
0700), then run `python3 install-cron.py` as the deploy user. Host cron must use
UTC. It preserves unrelated crontab entries. Jobs survive logout and reboot:

- Daily 03:15 Asia/Kolkata: local backup, retaining fourteen successful snapshots.
- Sunday 03:45 Asia/Kolkata: isolated restore verification.
- Every five minutes: local HTTP/container/disk/memory/backup health checks.

Backups pause app writes while capturing MongoDB with oplog, a Redis RDB with
recent edits, all persistent app data except disposable cache/output/tmp, and
Compose configuration including secrets. A deployment lock prevents concurrent
configuration changes. A watchdog unpauses after five minutes if the backup
process dies. Timeout or capture failure never publishes a successful snapshot.
Current small dataset capture took about two seconds; freeze duration grows
with data. Before larger rollout, use host-managed coordinated filesystem
snapshots or a different consistency strategy to avoid long pauses. Failed
`.partial` directories are retained for diagnosis and need manual review.

Snapshot files and directories are private but **not encrypted at rest by these
scripts**. This is same-host recovery only. Do not publish data/config backups
to GitHub. Off-host encrypted backups and external uptime/push alerts remain
unconfigured. `health.json` and `*-attempt.json` expose local state; failures and
changes are logged with `logger` under `iitmandi-latex-*` in the system journal.

`verify-backup.py` hashes every backup file, reads every archive member, restores
MongoDB including indexes/oplog in an isolated no-network temporary container,
compares user/project/document counts, checks the Redis RDB, and boots an
isolated Redis instance from it. It never restores over production. The test
uses bounded scratch memory; expand its 2 GiB tmpfs for larger databases.
This is data restore verification, not a complete replacement-host login test.

For real disaster recovery, first preserve the broken deployment, stop app
writes and Redis, restore `app.tar.gz` with numeric ownership to the configured
app data directory, compare the saved Compose config, restore MongoDB with
`mongorestore --drop --oplogReplay --gzip --archive`, and restore Redis into a
fresh Redis data directory from `redis.rdb` (do not leave an old AOF that would
supersede the RDB). Start Redis and app with the snapshot's tested image and
compile-image alias; verify login, existing documents, compilation and downloads
before reopening access. Review host paths and credentials on a replacement
host. Never run live restore automatically as a scheduled check.

`load-check.py` runs eight disposable no-network / 1 CPU / 1.5 GiB / 256 PID
sandboxes, compiling a 36-page XeLaTeX document in each. No real project is
modified. This does not measure authenticated HTTP, browser sessions, or the
application queue under 200 users.

## Restoring onto a replacement host

Tested end to end in [the restore drill](../../../docs/restore-drill.md): a
snapshot from one host, an empty second host, login and an existing project
open afterwards, including an edit that was only in Redis at capture time.
As root, with the snapshot copied to `SNAP` on the new host:

1. Check the files: each sha256 in `SNAP/manifest.json` must match.
2. Get the images while the next steps run; none is in the snapshot. `docker
   pull` the app image named in `manifest.json`, then `docker pull` the
   compile image named in its `org.iitmandi.compile-image` label and `docker
   tag` it as `TEX_LIVE_DOCKER_IMAGE` from `server.env`, as `deploy.py` does.
   Pull mongo:8.0, redis:7.4-alpine and glauth/glauth:v2.5.4. This took 525 s
   in the drill, longer than the data steps.
3. `tar -xpzf SNAP/compose.tar.gz -C /srv/iitmandi-latex`, then `chmod 644
   compose/mongodb-init-replica-set.js` (mongo reads it as uid 999 on an empty
   data directory) and write the new host's address into
   `compose/site-url.env`. Snapshots taken so far carry the old address and
   the script as 0600.
4. `mkdir -p data/app && tar -xpzf SNAP/app.tar.gz --numeric-owner -C data/app`.
5. Redis: copy `SNAP/redis.rdb` to `data/redis/dump.rdb` in an empty
   directory and start `redis:7.4-alpine` on it once with `redis-server
   --appendonly no`. Check `redis-cli DBSIZE`, run `redis-cli CONFIG SET
   appendonly yes`, wait until `redis-cli INFO persistence` shows
   `aof_rewrite_in_progress:0`, then `redis-cli SHUTDOWN`. Do not start the
   service straight on `dump.rdb`: with `--appendonly yes` it starts empty
   (0 keys in the drill) and recent edits are lost.
6. In `compose`, `docker compose up -d mongo` and wait for it to be healthy,
   then `docker exec -i iitmandi-latex-mongo mongorestore --drop --oplogReplay
   --gzip --archive < SNAP/mongo.archive.gz`. Compare the counts with
   `SNAP/counts.json`.
7. `docker compose up -d` and wait for `/status`. Log in, open an existing
   project, compile it and download it before giving out the address.

Sessions come back with Redis and `secrets.env`, so people stay logged in.
After a security incident, change `OVERLEAF_SESSION_SECRET` before step 7.
In the drill, steps 3 to 7 took 230 s for a 280 KB snapshot on a busy shared
machine; MongoDB restore time grows with the data.
