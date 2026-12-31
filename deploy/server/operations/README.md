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
only `docker-compose.yml`, `server.env`, the replica-set init script and (when
present) `git-access.yml`. Install
capacity.override.yml as `/srv/iitmandi-latex/compose/docker-compose.override.yml`.
It sets 600 editor sessions, 32 active compile slots, up to 1,000 compile
containers that stay up, 600 of them made in advance, 500 MB base / 5,000 MB
flexible per-owner storage, and 15% disk reserve. It does not create accounts or
change the login allowlist. The load test behind these numbers is in
[docs/load-test.md](../../../docs/load-test.md).

Install these Python files in `/srv/iitmandi-latex/operations` (directory mode
0700), then run `python3 install-cron.py` as the deploy user. Host cron must use
UTC. It preserves unrelated crontab entries. Jobs survive logout and reboot:

- Daily 03:15 Asia/Kolkata: local backup, retaining fourteen successful snapshots.
- Sunday 03:45 Asia/Kolkata: isolated restore verification.
- Every five minutes: local HTTP/container/disk/memory/compile queue/backup health checks,
  with deduplicated alerts and recovery notices ([Health alerts](#health-alerts)).

Backups pause app writes while capturing MongoDB with oplog, a Redis RDB with
recent edits, all persistent app data except disposable compiles/cache/output/tmp, and
Compose configuration including secrets. A deployment lock prevents concurrent
configuration changes. A watchdog unpauses after five minutes if the backup
process dies. Timeout or capture failure never publishes a successful snapshot.
Current small dataset capture took about two seconds; freeze duration grows
with data. Before larger rollout, use host-managed coordinated filesystem
snapshots or a different consistency strategy to avoid long pauses.

Retention counts only completed snapshots named by their UTC time
(`YYYYMMDDTHHMMSSZ` with a `manifest.json`): it keeps the one just published
and the thirteen named before it, so `last-success.json` never points at a
deleted snapshot. Snapshots named after the one just published (taken while
the clock was ahead, or copied in by hand) are not counted and never deleted.
A failed attempt publishes nothing, deletes nothing and stays as
`STAMP.partial` with a `failure.json` (error and the size of each file
captured so far). The health monitor reports failed attempts and snapshots
dated in the future until someone reviews and removes them, and also reports
a `last-success.json` whose snapshot is gone. Other directories in
`backups/scheduled` are never rotated.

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

It also compares the owners and modes saved in `compose.tar.gz` with what the
services need, and fails if a restore would not start:

- everything is owned by the `User=` of `iitmandi-latex-deploy.service` on this
  host (in the archive, by uid or by user name, since tar restores by name),
  because `deploy.py` runs as that user: it copies the whole directory to
  `deploy/before-*` (owner read on every file) and rewrites `.env`,
  `docker-compose.yml`, `server.env`, `mongodb-init-replica-set.js` and (when
  present) `git-access.yml` (owner
  read/write on those, and 0700 on `compose`);
- nothing is writable by other users (group-writable only for that user's own
  group, in the archive by gid or by group name), and `compose` itself is 0700
  because it holds credentials;
- `secrets.env`, `ldap.env`, `ldap.cfg`, `campus-ldap.env`, `google-signin.env` and `*.key` files give no access to
  group or others (0600 as the unit's `UMask=0077` makes them, or 0400);
- the six files the stack needs are present (`.env`, `docker-compose.yml`,
  `server.env`, `secrets.env`, `ldap.cfg`, `mongodb-init-replica-set.js`);
- `mongodb-init-replica-set.js` is readable by uid 999. The mongo image runs it
  as that user when it starts on an empty data directory; if it cannot, mongo
  exits, the replica set is never created and the app never starts. `deploy.py`
  installs it 0644 for this reason. glauth and the app's nginx read their files
  as root.

`python3 verify-backup.py --config PATH` runs only this check, on a restored
`compose` directory or on a `compose.tar.gz`, and prints an inventory of
names, modes and owners (never contents). `--unit FILE` compares with a unit
file other than `/etc/systemd/system/iitmandi-latex-deploy.service`; the
`LATEX_DEPLOY_UNIT` environment variable does the same for both this and the
weekly check (`--unit` wins when both are set).

For real disaster recovery, first preserve the broken deployment, stop app
writes and Redis, restore `app.tar.gz` with numeric ownership to the configured
app data directory, and restore the saved Compose config as root with
`tar -xpzf SNAPSHOT/compose.tar.gz -C /srv/iitmandi-latex` (without
`--numeric-owner`, so files go to the deploy account by name even if its uid
differs on a new host). Run `python3 operations/verify-backup.py --config
/srv/iitmandi-latex/compose` and fix what it reports before starting anything,
for example `chown -R DEPLOY_USER: compose` or `chmod 644
compose/mongodb-init-replica-set.js`. Then restore MongoDB with
`mongorestore --drop --oplogReplay --gzip --archive`. Restore Redis into a
fresh, empty data directory: the service runs with `--appendonly yes`, which
ignores a lone `dump.rdb` and starts empty. Copy `redis.rdb` there as
`dump.rdb` (owner 999), start `redis:7.4-alpine` on that directory once with
`redis-server --appendonly no`, check `redis-cli DBSIZE`, run `redis-cli CONFIG
SET appendonly yes`, wait until `redis-cli INFO persistence` shows
`aof_rewrite_in_progress:0`, then `redis-cli SHUTDOWN`; the normal service then
starts with the same keys. Start the app with the snapshot's tested image and
compile-image alias; verify login, existing documents, compilation and downloads
before reopening access. Review host paths, credentials, `site-url.env` and
`LATEX_APP_CPUS` (default 8; lower it in `compose/.env` on a smaller machine) on
a replacement host. For a full replacement host, follow
[Restoring onto a replacement host](#restoring-onto-a-replacement-host). Never
run live restore automatically as a scheduled check.

`compare-profile.py` compares the running server with its versioned Compose
inputs and changes nothing. It reads `/srv/iitmandi-latex/compose`, `docker
inspect` of the project's containers and the `deploy/server` folder it is run
from, then lists by key: where each setting comes from, whether it differs from
the versioned files, whether the running container still matches its inputs,
and what the next `deploy.py` run does to it. That last column is a dry run:
`deploy.py` replaces only `docker-compose.yml`, `server.env`, the
replica-set script and (when present) `git-access.yml`, rewrites `.env` with `LATEX_IMAGE` set (other keys are
kept, comments and blank lines are not) and keeps everything else, including
`docker-compose.override.yml`. The dry run covers environment keys (including
keys only the next `docker-compose.yml` reads, such as those in a newly listed
env file) and the app's published ports, mounts, memory and CPU limits, and
names any env file the next `docker-compose.yml` requires that the Compose
directory lacks. Environment values and private file contents are compared in
memory and never printed; ports, mounts and CPU/memory limits are shown. Flags
mark keys that change capacity, proxy ports, the login profile or hold secrets.
The report ends with the persisted local overrides a deployment must keep, then
anything that needs attention: a replaced file edited in place, a container
that is missing, stopped or no longer matches its inputs, a change the next
deployment makes to the app, an installed override that lags
`capacity.override.yml`, an installed `deploy.py` that differs from the
deployed commit's copy, a private file (or an override holding a secret) that
group or others can access, or a file the script could not read.

Run it as the owner of the Compose directory, the `User=` of
`iitmandi-latex-deploy.service`. The directory is mode 0700, so no other user
can read it.

```
work=$(mktemp -d)
git -C "$work" init -q
git -C "$work" fetch -q --depth 1 https://github.com/AcadSecy/iitmandi-latex-deploy.git \
  "$(cat /srv/iitmandi-latex/deploy/deployed-commit)"
git -C "$work" checkout -q FETCH_HEAD
python3 "$work/deploy/server/operations/compare-profile.py"                  # changed keys only
python3 "$work/deploy/server/operations/compare-profile.py" --all            # every key
python3 "$work/deploy/server/operations/compare-profile.py" --json --strict  # exit 1 on attention
rm -rf "$work"
```

Fetch a candidate commit instead of the deployed one to preview what its
deployment would change. A candidate's `deploy.py` is then listed as replaced
by the next deployment, in the notes rather than under attention, because
`deploy.py` installs its own commit's copy after a successful deployment. The
script reads the checkout's commit with `git`, so run it from a git checkout as
above; from a plain copy the commit is unknown and a differing `deploy.py`
stays an attention item. The script needs `python3-yaml` and Docker access.

To restart Redis, run `docker compose restart redis` in
`/srv/iitmandi-latex/compose` at a quiet time and let Docker finish, however
long it takes. It stops Redis cleanly; sessions, acknowledged edits and editor
places are kept, and the compile queue is unaffected. In the drill, lines typed
while Redis was away were saved after outages of up to 30 seconds; after 60
seconds the editor showed Out of sync and they were kept only in that dialog,
not on the server. Never `docker kill`
Redis or remove its data. Results and how to repeat the drill:
[Redis restart and recovery](../../../doc/testing/redis-restart-159.md).

`load-check.py` runs eight disposable no-network / 1 CPU / 1.5 GiB / 256 PID
sandboxes, compiling a 36-page XeLaTeX document in each. No real project is
modified. This does not measure authenticated HTTP, browser sessions, or the
application queue under 600 users.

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

### Timed check after an update

After an update, run the timed check with a test account (never a person's):

```
SMOKE_EMAIL=<test account> SMOKE_PASSWORD=<password> \
    python3 /srv/iitmandi-latex/operations/smoke-check.py --timed \
    --public https://latex.iitmandi.ac.in
```

On a terminal you can omit `SMOKE_PASSWORD` and enter it at the hidden prompt.
The command refuses to run if three or more people have a project open in
`iitmandi-latex`, if the container is missing or stopped, or if Docker cannot
read that count. Pass `--force` to run anyway. Use `--container` if the app
container has another name.

It signs in, opens the project list, makes an example project, compiles it,
waits for the PDF, reads its history, deletes the project and signs out. It
prints each step's time, limit and reason, then one line `PASS` or `FAIL`. It
also deletes the project if stopped with Ctrl-C or `SIGTERM`. The delete step
uses the normal HTTP delete route, so the project moves to `DeletedProject`
until retention expires. That matches deleting a project in the web interface.
The password is never printed or saved.

Exit codes: `0` for `PASS`, `1` for `FAIL`, `2` when refused because three or
more people are online, `128 + signal` when stopped, `64` for a usage error and
`70` for a script error.

When `/srv/iitmandi-latex/operations` exists (or `LATEX_ROOT` points to a root
whose `operations` folder exists), the latest result goes to
`operations/last-timed-check.json`. Pass `--timed-record PATH` to pick another
file, and `--out DIR` to also save a timestamped `timed-<UTC time>.json`.

`monitor.py` reads `operations/last-timed-check.json` when present and shows it
in `health.json` and notices, including `monitor.py --summary`. That summary
prints current health, open problems and the last timed check, and sends it to
any configured alert destination without changing `alert-state.json`. A missing
result is omitted. A failing timed check does not mark the monitor unhealthy.
An unreadable result is listed under `unread`.

## Mail relay check

`smtp-check.mjs` tests the approved relay with the same `OVERLEAF_EMAIL_*`
settings, settings file and mail library as the web app, from a throwaway
container of the deployed image. It never runs inside the live container. Put
the settings in a private file (`chmod 600`, one `KEY=value` per line, no
quotes). Run it without a flag first: it connects, starts TLS and logs in, but
sends nothing. Then run it once with `--send` and `SMTP_CHECK_TO` set: it sends
one plain-text message and prints the relay host, sender, site URL, the relay's
reply and the message id. It never prints the recipient, SMTP user or password.
The full command is at the top of the script.

Outbound port 25 is blocked from this host; use 587 (STARTTLS,
`OVERLEAF_EMAIL_SMTP_SECURE=false`) or 465 (`OVERLEAF_EMAIL_SMTP_SECURE=true`).
Set `OVERLEAF_EMAIL_SMTP_NAME=latex.iitmandi.ac.in` so the relay is not greeted
with a container id. For the live app, keep these keys in `compose/secrets.env`,
which deployments do not replace.

## Health alerts

`monitor.py` writes each reading to `health.json` and exits 1 while anything is
unhealthy. Notices are deduplicated per problem in `alert-state.json`: a
problem is raised once it has failed two checks (about ten minutes) and cleared
with one recovery notice after two passing checks in a row. A single failed
check, such as a restart during a deployment, does not alert. A paused
container counts as down, although Docker still reports it as running: the
backup's pause of a few seconds is seen by at most one check, while an app
still paused five minutes later, after its watchdog failed, alerts. A
dependency that flaps is reported once and recovers once. A second problem
during an open incident is announced on its own, with the first listed as still
failing. An open incident is reminded every twelve hours, once for all its
problems.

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
state. Run `python3 monitor.py --summary` to print and send a daily summary
with current health, open problems and the last timed check when one exists.
It does not change the alert state, and exits 0 when no destination is
configured. Other destinations can be added as a sender factory in `SINKS`. No
destination is configured on the Institute server yet; until one is, alerts
reach only the journal.

Run `monitor.py` and `--test-alert` only as the deploy user (the `User=` of
`iitmandi-latex-deploy.service`), who owns `/srv/iitmandi-latex/operations`
and whose crontab runs the monitor. Files created as root would stop the cron
run, so the monitor refuses to run as any user other than the owner of that
directory.

The monitor asks the app for `/status` on the port Docker publishes the app
container on, with the same rule as `deploy.py`: a binding to every address is
checked on loopback and a binding to one address on that address. A
`LATEX_PORT` other than 8080 therefore needs no extra setting. If the container
is missing or publishes nothing, it falls back to `http://127.0.0.1:8080/status`.
Each reading in `health.json` lists the URLs it checked under `status_urls`.

A deployment hold (`deploy.py --hold`) is shown as `deploy_hold` in
`health.json`, with when it was placed and why, and in every notice. It is a
problem only once it has lasted 24 hours, because staging is not deployed
until `deploy.py --resume`. The rotation checks from `backup.py` have their own
keys: `backup-snapshot` (the last successful snapshot is gone),
`backup-partial` (failed attempts kept for review) and `backup-future`
(snapshots dated in the future, which rotation never deletes).

### Disk levels

The levels are those of [the disk record](../../../doc/testing/disk-runway-118.md),
read with `statfs` on the filesystem that holds the deployment, which needs no
root. On ZFS the free space is what is left for this dataset, so it also falls
when other datasets in the pool grow.

| Key | Alerts when | Clears at | What to do |
| --- | --- | --- | --- |
| `disk-notice` | less than 1,000 GiB free | 1,100 GiB | Next working day: remove old app images and finished test stacks |
| `disk-use` | more than 25 GiB a day used, averaged over the last seven days | 22.7 GiB a day | The same; find what grows |
| `backup-size` | the newest backup snapshot is larger than 25 GiB | 22.7 GiB | Keep fewer local snapshots, or move them off the host |
| `disk` | 80% used, or less than 200 GiB free | 78% used and 220 GiB free | Within four working hours: stop test stacks and image builds, make room |
| `disk-critical` | less than 50 GiB free | 55 GiB | At once: stop the deploy timer and put the site in maintenance |

A level clears only once the reading is better than it by a tenth, so a value
that hovers around a level gives one alert and one recovery. Each level alerts
on its own, so an alert follows when a notice turns into something worse. The
first average over a week appears after seven days; one reading a day is kept in
`alert-state.json`. A disk that cannot be read is itself a problem
(`disk usage unavailable`). On a small test machine the notice is always open.

### Compile queue

`compile-queue` alerts when the first of the waiting compiles has waited 60
seconds or longer for a free slot at two checks in a row, so when waits last,
not after one busy minute. A compile gives up its slot after 60 seconds when
others wait, so longer waits mean that the server cannot keep up; the counts are
on `/admin/capacity`. A compile that waits only for the same user's earlier one
does not count. `health.json` has the number as `compile_wait_seconds`; `null`
means that the running build does not report it.

The app's web process gives the number on its own `/metrics` page, without a
name or a project. That page listens on loopback inside the container and nginx
answers 404 for it, so the monitor asks from inside with `docker exec`. To read
it by hand:

```
docker exec iitmandi-latex curl -s -A kube-probe http://127.0.0.1:4000/metrics | grep compile_queue
```

### Readings that fail

Checks that the others must not depend on (the average use, the size of the
snapshot, the compile queue) never stop a run. What they could not read is listed with the reason
under `unread` in `health.json` and in each notice, and once in the journal. An
open problem whose reading fails stays open.

To exercise the monitor without the live service, point it at a disposable
directory and stack with `LATEX_ROOT`, `MONITOR_STATUS_URL` (used instead of
the published port) and `MONITOR_CONTAINERS` (comma-separated, app container
first).

### Rollout

`deploy.py` does not install the operations scripts, so merging changes nothing
on the server. After merging, a server administrator, as the deploy user:

1. Copies `monitor.py` and `alert.env.example` from the merged branch into
   `/srv/iitmandi-latex/operations`, keeping the deploy user as owner. The cron
   line does not change, so `install-cron.py` need not be run again. Copy to a
   name of its own first and then `mv` it over `monitor.py`, so that cron never
   starts half a file. The state files can be read by the version before and
   after, so going back needs only the old file; it reports open problems that
   it does not know as recovered.
2. Runs `python3 /srv/iitmandi-latex/operations/monitor.py` once and checks
   that it prints no Python error and writes `operations/health.json` and
   `operations/alert-state.json`. It exits 1 while any problem is open.
3. Checks `journalctl -t iitmandi-latex-monitor --since -15min` after the next
   two five-minute runs for errors.
4. Once #23 chooses a destination, creates `alert.env` and runs
   `python3 monitor.py --test-alert`.

## Restoring onto a replacement host

Tested end to end in [the restore drill](../../../docs/restore-drill.md): a
snapshot from one host, an empty second host, login and an existing project
open afterwards, including an edit that was only in Redis at capture time.

A snapshot holds only the Compose directory, the app data volume, MongoDB and
Redis. It does not hold Docker, the deploy account, the directories under
`/srv/iitmandi-latex`, `deploy.py`, `/srv/iitmandi-latex/deploy/`, the systemd
units, the operations scripts, `alert.env`, the crontab or container images.

The step numbers below match `doc/testing/restore-drill/restore.sh`, which runs
steps 2 to 8. As root, with the snapshot ready to copy to `SNAP` on the new
host:

1. Prepare the new host before copying or restoring data (none of this is in
   the snapshot):
   - Install `docker.io`, `docker-compose-v2`, `git`, `curl`, `python3` and
     `cron`. Confirm `docker` and `cron` are enabled. Keep the host time zone
     in UTC (`timedatectl show -p Timezone --value`) so cron schedules match.
   - Create the deploy account named by `User=` in
     `deploy/server/iitmandi-latex-deploy.service` (shown below as
     `DEPLOY_USER`), with a home directory and in the `docker` group:
     `useradd --create-home --shell /bin/bash --groups docker DEPLOY_USER`.
   - Create `/srv/iitmandi-latex` and its `data`, `deploy` and `backups`
     directories owned by `DEPLOY_USER`, plus `compose` and `operations` owned
     by `DEPLOY_USER` with mode `0700`.
   - Install `deploy/server/deploy.py` at `/srv/iitmandi-latex/deploy.py`
     (owned by `DEPLOY_USER`, mode `0644`).
   - Install `backup.py`, `verify-backup.py`, `job.py`, `monitor.py` and
     `install-cron.py` from `deploy/server/operations/` into
     `/srv/iitmandi-latex/operations/` (owned by `DEPLOY_USER`, mode `0644`).
     Copy any other tools you run on the host (for example `alert.env.example`,
     `smoke-check.py` or `smtp-check.mjs`).
   - Install `deploy/server/iitmandi-latex-deploy.service` and
     `deploy/server/iitmandi-latex-deploy.timer` in `/etc/systemd/system/` (mode
     `0644`), then run `systemctl daemon-reload`. Do not enable the timer or
     install the crontab yet; that happens in step 9.
   - Copy the snapshot to `SNAP` (for example
     `/srv/iitmandi-latex/backups/restore/STAMP`, parent directory mode `0700`).
2. Check the files: each sha256 in `SNAP/manifest.json` must match.
3. Get the images while the next steps run; none is in the snapshot. `docker
   pull` the app image named in `manifest.json`, then `docker pull` the
   compile image named in its `org.iitmandi.compile-image` label and `docker
   tag` it as `TEX_LIVE_DOCKER_IMAGE` from `server.env`, as `deploy.py` does.
   Pull mongo:8.0, redis:7.4-alpine and glauth/glauth:v2.5.4. This took 525 s
   in the 7 December 2026 drill, longer than the data steps.
4. `tar -xpzf SNAP/compose.tar.gz -C /srv/iitmandi-latex` (without
   `--numeric-owner`, so files go to `DEPLOY_USER` by name even if its uid
   differs on the new host). Update `OVERLEAF_SITE_URL` in
   `compose/site-url.env` without overwriting other settings in the file; the
   snapshot carries the old address. If the new host
   has fewer than 8 CPUs, set `LATEX_APP_CPUS` in `compose/.env` to its CPU
   count or lower: `docker-compose.yml` defaults to 8, and Docker refuses a
   limit above the host's CPU count. Run
   `python3 /srv/iitmandi-latex/operations/verify-backup.py --config
   /srv/iitmandi-latex/compose` and fix what it reports (for example
   `chown -R DEPLOY_USER: /srv/iitmandi-latex/compose` or `chmod 644
   /srv/iitmandi-latex/compose/mongodb-init-replica-set.js`). Snapshots taken
   before `deploy.py` installed `compose/mongodb-init-replica-set.js` as 0644
   carry it as 0600: `chmod 644` it, since mongo reads it as uid 999 on an
   empty data directory.
5. `mkdir -p /srv/iitmandi-latex/data/app && tar -xpzf SNAP/app.tar.gz
   --numeric-owner -C /srv/iitmandi-latex/data/app`.
6. Redis: copy `SNAP/redis.rdb` to `/srv/iitmandi-latex/data/redis/dump.rdb`
   (owner 999) in an empty directory and start `redis:7.4-alpine` on it once
   with `redis-server --appendonly no`. Check `redis-cli DBSIZE`, run
   `redis-cli CONFIG SET appendonly yes`, wait until `redis-cli INFO
   persistence` shows `aof_rewrite_in_progress:0`, `aof_rewrite_scheduled:0`
   and `aof_enabled:1`, then `redis-cli SHUTDOWN`. Do not start the service
   straight on `dump.rdb`: with `--appendonly yes` it starts empty (0 keys in
   the drill) and recent edits are lost.
7. In `/srv/iitmandi-latex/compose`, `docker compose up -d mongo` and wait for
   it to be healthy, then `docker exec -i iitmandi-latex-mongo mongorestore
   --drop --oplogReplay --gzip --archive < SNAP/mongo.archive.gz`. Compare the
   counts with `SNAP/counts.json`.
8. `docker compose up -d` and wait for `/status`. Log in, open an existing
   project, compile it and download it before giving out the address.
9. After the restored portal passes checks, turn updates and schedules back on
   and take a first backup:
   - As `DEPLOY_USER`, place a hold so the timer does not replace the restored
     version yet: `python3 /srv/iitmandi-latex/deploy.py --hold "restored from a
     backup; lift it once the site is checked"`.
   - As root, run `systemctl enable --now iitmandi-latex-deploy.timer`.
   - As `DEPLOY_USER`, install the crontab:
     `python3 /srv/iitmandi-latex/operations/install-cron.py` (daily backup,
     Sunday restore check and five-minute monitor).
   - As `DEPLOY_USER`, run `python3 /srv/iitmandi-latex/operations/job.py
     backup` and check that `operations/backup-attempt.json` shows
     `"state": "success"`.
   - Restore `operations/alert.env` (mode `0600`) if alerts were configured and
     check it with `python3 /srv/iitmandi-latex/operations/monitor.py
     --test-alert`. Reapply any deploy limits stored in
     `/srv/iitmandi-latex/deploy/` (for example `--fewer-than` or `--hours`),
     since that directory is not in the backup.
   - Lift the hold with `python3 /srv/iitmandi-latex/deploy.py --resume` when
     ready for automatic updates.

Sessions come back with Redis and `secrets.env`, so people stay logged in.
After a security incident, change `OVERLEAF_SESSION_SECRET` before step 8.
In the 7 December 2026 nested-Docker drill (images already pulled), steps 2 and
4 to 8 took 230 s for a 280 KB snapshot on a busy shared machine; MongoDB
restore time grows with the data.
