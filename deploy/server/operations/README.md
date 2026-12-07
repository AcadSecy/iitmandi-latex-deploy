# Server operations

Site admins can open **Admin Panel → Capacity and usage** (`/admin/capacity`)
for read-only editor-place counts, compile occupancy/outcomes and filesystem
headroom. The same aggregate JSON is at `/admin/capacity/data`. Readings show
timestamps and stale/unavailable states; effective configuration is distinct
from measured capacity. No additional monitoring port or Docker access is
required. [Sources, limits and verification](../../../doc/testing/capacity-dashboard-52.md)
explain the single-process counters and storage coverage.

Each source shows its reading age and a Fresh, Stale or Unavailable badge.
A reading is stale when it is older than 30 seconds, or its latest refresh
failed or took longer than 1.5 seconds; its figures are then the last
successful reading, not current load, and their column is headed
**Count (stale)** or **Amount (stale)**. Unavailable means no reading has
succeeded since the web process started, and no figures are shown. A page
left open marks its readings stale once they pass 30 seconds; select
**Refresh readings**. Each failed or slow refresh is logged in
`/var/log/overleaf/web.log` as `capacity reading was not refreshed`, with the
source and reason. When a source stays stale after a refresh, do not plan
capacity on its figures; check what it reads:

- **Editor places**: Redis (`iitmandi-latex-redis`); editor admission uses the
  same store, so check it first.
- **Compile queue**: the web process itself; check the web log.
- **Storage and headroom**: the data mount (`STORAGE_DISK_PATH`, by default
  `/var/lib/overleaf/data`); compare with `df -h` on the host.

[Stale and unavailable readings](../../../doc/testing/capacity-stale-readings-137.md)
has the checks and screenshots.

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

## Post-deployment smoke record

`smoke-check.py` records one timestamped row per check, with the endpoint, the
layer's owner and the evidence, so that a broken layer cannot hide behind a
working one. Run it on the host after a rollout, then again after the first
monitored period:

```
python3 /srv/iitmandi-latex/operations/smoke-check.py \
    --public https://latex.iitmandi.ac.in --origin http://127.0.0.1:8080 \
    --container iitmandi-latex --state /srv/iitmandi-latex/deploy \
    --expect-commit <released commit> --expect-digest <released sha256 digest> \
    --out /srv/iitmandi-latex/operations/smoke --label "first check after the rollout"
```

| Layer | What it checks |
| --- | --- |
| origin | `/status` of the app on the host, without the Institute proxy |
| public | `/status` through the proxy, and the certificate's expiry (fails under 7 days) |
| editor | the editor's real-time handshake and WebSocket, logged out, through the public address and at the origin with the proxy's headers; with a test account, a session that joins the project, opens its main document and makes an edit and its undo |
| compile | with the test account, a compile of the same project and the PDF download |
| support | the Report a problem page and its mail link; a mailbox on a reserved domain such as `.test` fails, because reports to it are never delivered |
| release | the running image, its repository digest and commit, the compile image alias, the deployer's record and the version the public site reports |

It writes `smoke-<UTC time>.json` and `.md` to `--out` (a second run in the
same second adds `-2`) and prints the markdown table. The exit code adds the bits of the failed layers: origin 1,
public 2, editor 4, release 8, support 16, compile 32 (so 4 means only the
editor path failed); 64 is a usage error and 70 an error in the script. Skipped rows do
not count. `--owner public="DCS network team"` names who answers for a layer.

The logged-out checks change nothing. For the test-account session, set
`SMOKE_EMAIL` and `SMOKE_PASSWORD` in the environment (never on the command
line) for a test account, never a person's. The session edits and restores
that account's "Smoke check" project, created on first use, then compiles it
(`--no-compile` leaves that out). The record holds neither the credentials nor
the support mailbox's name, only its domain.

Logged out, the real-time service must accept the WebSocket and then refuse
the missing session. After a stop signal it drains: for as long as an editor
stays connected (up to about 80 seconds) the handshake still answers 200 but
every new connection is refused with "retry", so a handshake alone would pass.
Once it has exited, `/socket.io` answers 502. Both fail the editor rows while
the origin and public `/status` rows still pass.

`monitor.py` checks only `/status` and the container states. The real-time
service runs inside the app container, so the monitor stays healthy when only
the editor path is down. Run `smoke-check.py` to detect that case.
