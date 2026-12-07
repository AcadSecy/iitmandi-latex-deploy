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
- Every five minutes: local HTTP/container/disk/memory/backup health checks,
  with deduplicated alerts and recovery notices ([Health alerts](#health-alerts)).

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
to GitHub. Off-host encrypted backups, an external uptime check and push alerts
remain unconfigured: `monitor.py` can deliver alerts, but no destination is set
until #23 chooses one ([Health alerts](#health-alerts)). `health.json` and `*-attempt.json` expose local state; failures and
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

## Health alerts

`monitor.py` writes each reading to `health.json` and exits 1 while anything is
unhealthy. Notices are deduplicated per problem in `alert-state.json`: a
problem is raised once it has failed two checks (about ten minutes) and cleared
with one recovery notice after two passing checks in a row. A single failed
check, such as a restart during a deployment, does not alert. A dependency that
flaps is reported once and recovers once. A second problem during an open
incident is announced on its own, with the first listed as still failing. An
open incident is reminded every twelve hours, once for all its problems.

Each notice names the new, still-failing and recovered problems with their
first and last failing times and number of failing checks, then the current app
HTTP status, containers, disk, memory, backup age and app image. A stale backup
with a running app therefore reads as `app HTTP status: 200` and
`last successful backup: 31.2 h ago`, not as an outage. An app that answers
with an error reads as, for example, `app HTTP status: 503`; `no response`
means it did not answer at all. While Docker cannot be inspected, a container
that was already failing stays open: it is not counted as recovered until
Docker answers and the container is running again.

Notices always go to the journal (`journalctl -t iitmandi-latex-monitor`) and
to `alert-events.jsonl`, which also records every delivery attempt. To reach a
person, copy `alert.env.example` to `/srv/iitmandi-latex/operations/alert.env`
as the deploy user (mode 0600) and set one or both destinations:

- `ALERT_WEBHOOK_URL`. With `ALERT_WEBHOOK_FORMAT=json` it posts
  `{"text": ...}` (Slack, Mattermost or Google Chat incoming webhooks); with
  `text` it posts the plain message with a `Title` header (ntfy).
- `ALERT_COMMAND`, which runs with the message on standard input and
  `ALERT_SUBJECT` and `ALERT_KIND` in its environment, for example a mail
  script. Give the program's absolute path: cron's `PATH` is minimal. It is
  stopped after 30 seconds.

If `alert.env` exists but cannot be read (for example a copy owned by root) or
is not UTF-8 text, the checks still run with the default settings and no
destination, and `alert settings unreadable` is reported as a problem. Its
contents are never printed.

A notice that cannot be delivered stays queued in `alert-state.json` and is
retried at the next check, oldest first, so a recovery never arrives before its
alert. At most twenty undelivered notices are kept; when there are more,
reminders are dropped first and the oldest alert is always kept. Delivery
errors never print the webhook URL or the command and its arguments. After any
change run `python3 monitor.py --test-alert`: it reports each destination and
exits 1 if one failed or none is configured. It does not change the alert
state. Other destinations can be added as a sender factory in `SINKS`. No
destination is configured on the Institute server yet; until one is, alerts
reach only the journal.

Run `monitor.py` and `--test-alert` only as the deploy user (the `User=` of
`iitmandi-latex-deploy.service`), who owns `/srv/iitmandi-latex/operations`
and whose crontab runs the monitor. Files created as root would stop the cron
run, so the monitor refuses to run as any user other than the owner of that
directory.

To exercise the monitor without the live service, point it at a disposable
directory and stack with `LATEX_ROOT`, `MONITOR_STATUS_URL` and
`MONITOR_CONTAINERS` (comma-separated, app container first).

### Rollout

`deploy.py` does not install the operations scripts, so merging changes nothing
on the server. After merging, a server administrator, as the deploy user:

1. Copies `monitor.py` and `alert.env.example` from the merged branch into
   `/srv/iitmandi-latex/operations`, keeping the deploy user as owner. The cron
   line does not change, so `install-cron.py` need not be run again.
2. Runs `python3 /srv/iitmandi-latex/operations/monitor.py` once and checks
   that it prints no Python error and writes `operations/health.json` and
   `operations/alert-state.json`. It exits 1 while any problem is open.
3. Checks `journalctl -t iitmandi-latex-monitor --since -15min` after the next
   two five-minute runs for errors.
4. Once #23 chooses a destination, creates `alert.env` and runs
   `python3 monitor.py --test-alert`.
