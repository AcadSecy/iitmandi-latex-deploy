# Backups

## On the Institute server today

The scripts in this folder do not run on the Institute server. Checked read-only on 7 December 2026: restic is not installed, `/etc/iitmandi-latex/`, `/usr/local/sbin/iitmandi-latex-backup` and the `iitmandi-latex-backup` timer do not exist, and there is no Toolkit checkout for the scripts to read. The server runs the Compose profile in [`deploy/server`](../../server/README.md) and is backed up by [`deploy/server/operations`](../../server/operations/README.md), from the deploy user's crontab (the server clock is UTC):

| When (IST) | Job | What it does |
| --- | --- | --- |
| Daily 03:15 | `job.py backup`, which runs `backup.py` | Pauses the app for a few seconds and writes a snapshot to `/srv/iitmandi-latex/backups/scheduled/<UTC time>`: `mongo.archive.gz` (`mongodump --oplog`), `redis.rdb`, `app.tar.gz` (app data without compile output, cache and `tmp`), `compose.tar.gz` (the whole Compose folder, secrets included), `counts.json`, and `manifest.json` with checksums. Keeps the 14 newest snapshots. |
| Sunday 03:45 | `job.py restore`, which runs `verify-backup.py` | Checks the newest snapshot's checksums and restores it into temporary containers with no network, never over the live database. It checks the data only: it does not start the app or log in. |
| Every 5 minutes | `monitor.py` | Writes `/srv/iitmandi-latex/operations/health.json` and logs alerts, among them a backup older than 30 hours. |

On 7 December 2026 there were 14 snapshots (14 MB in all), the newest from 03:15 IST that day, and the last weekly check (Sunday 6 December, 03:45 IST) had passed.

Until off-host backups are set up:

- The snapshots are on the same filesystem as the data. Losing the server or its storage loses the backups too. `health.json` says so with `"off_host_backup": false`.
- They are not encrypted, and `compose.tar.gz` holds the session and invite secrets. The folders are readable only by the deploy user (and root).
- The TeX Live compile image (about 7 GB) is not in them. A replacement server pulls it from GHCR when the deployer runs.
- The weekly check restores the data only. It does not replace a full restore drill onto another machine, with logging in, opening and compiling projects. One such drill is recorded in [`docs/restore-drill.md`](../../../docs/restore-drill.md).

Restoring onto the same or a new server is described under "real disaster recovery" in the [operations README](../../server/operations/README.md), and installing the server in [`deploy/server`](../../server/README.md). To check the backups on the server, as the deploy user:

```sh
crontab -l                                        # the IITMANDI LATEX OPERATIONS block
ls /srv/iitmandi-latex/backups/scheduled          # snapshots and last-success.json
cat /srv/iitmandi-latex/operations/health.json    # backup_age_hours, off_host_backup and alerts
journalctl -t iitmandi-latex-backup -t iitmandi-latex-restore --since yesterday
```

## Planned: off-host restic backups (not installed)

The rest of this page is the off-host backup planned for the Toolkit layout in the [production plan](../README.md): nightly, off-host, encrypted, with 7 days of retention, as required by the implementation plan. It runs on the host that runs the Toolkit, without stopping the platform. It is not installed on the Institute server, and these points need work before it can be:

- `backup.sh` and `restore.sh` stop with "no Toolkit config" unless they find the Toolkit's `config/overleaf.rc`, which gives them the data paths. Both default to the Toolkit's container names (`sharelatex`, `mongo`, `redis`), and `restore.sh` stops and starts the platform with the Toolkit's `bin/` scripts. The server's containers are `iitmandi-latex`, `iitmandi-latex-mongo` and `iitmandi-latex-redis`, its data is in `/srv/iitmandi-latex/data` and its configuration in `/srv/iitmandi-latex/compose`. Either adapt the scripts, or copy the local snapshots off the server instead.
- They run as root and install into `/etc/iitmandi-latex`, `/usr/local/sbin` and `/etc/systemd/system`. The deploy account cannot use sudo, so the host administrator has to install restic and the timer.
- A destination off the server (an SFTP account or an S3-compatible bucket) has to be provided, and the repository password kept offline.
- `IMAGES_DIR` (`/srv/iitmandi-latex/images`) does not exist on the server, so there are no TeX Live archives to back up.

### What is backed up

| Data | How |
| --- | --- |
| Users, projects, documents, comments (MongoDB) | `mongodump --oplog`, consistent at one point in time |
| Uploaded files, project history, templates (`OVERLEAF_DATA_PATH`) | Files, excluding compile output and caches |
| Git access data (`GIT_BRIDGE_DATA_PATH`) | Files, if git-bridge is enabled |
| Toolkit config (`config/`, includes secrets) | Files |
| TeX Live images (`IMAGES_DIR`, archives made by `texlive-images.sh`) | Files; restic uploads an archive once and only references it afterwards |

Before the dump, edits still held in Redis are flushed to the database. Redis itself is not backed up: it only holds sessions and in-flight edits, and a restore empties it.

Backups go to a [restic](https://restic.net) repository on another machine (an SFTP account on a backup server, or an S3-compatible bucket). restic encrypts and deduplicates, so each night only uploads what changed. One snapshot per day is kept for `KEEP_DAILY` days (default 7). Every Sunday a 5% sample of the stored data is read back to detect corruption.

### Setup (once, as root)

1. Install restic 0.14 or newer. On Ubuntu 24.04: `apt install restic`. On 22.04 the packaged version is too old, so install the release binary from GitHub.
2. Create the settings and the repository password. **Store a copy of the password somewhere safe and offline**: without it, the backups cannot be read.

   ```sh
   mkdir -p /etc/iitmandi-latex
   install -m 600 backup.env.example /etc/iitmandi-latex/backup.env   # then edit it
   openssl rand -base64 32 > /etc/iitmandi-latex/restic-password
   chmod 600 /etc/iitmandi-latex/restic-password
   ```

3. For an SFTP repository, give root's SSH key access to the backup account (`ssh-copy-id backup@BACKUP_HOST`) and connect once to accept the host key.
4. Create the repository:

   ```sh
   set -a; . /etc/iitmandi-latex/backup.env; set +a
   restic init
   ```

5. Install the scripts and the timer:

   ```sh
   install -m 750 backup.sh /usr/local/sbin/iitmandi-latex-backup
   install -m 750 restore.sh /usr/local/sbin/iitmandi-latex-restore
   install -m 644 iitmandi-latex-backup.service iitmandi-latex-backup.timer /etc/systemd/system/
   systemctl daemon-reload
   systemctl enable --now iitmandi-latex-backup.timer
   ```

6. Run a first backup and check it:

   ```sh
   systemctl start iitmandi-latex-backup.service
   journalctl -u iitmandi-latex-backup.service
   restic snapshots
   ```

The timer runs at about 02:30 server time. If the server was off at that time, the backup runs at the next boot.

### Restoring

```sh
iitmandi-latex-restore            # latest snapshot
iitmandi-latex-restore 4bba301e   # a specific snapshot, IDs from `restic snapshots`
```

The script asks for confirmation, stops the platform, replaces the data directories and the database with the snapshot, empties Redis and starts the platform again. Compile output is rebuilt on the next compile, and everyone has to log in again. The snapshot's Toolkit config is restored next to the staging directory for comparison, not over the live config.

`STAGING_DIR` (or `RESTORE_DIR`) needs free space for a full copy of the data.

The TeX Live images are not part of the restore, because a running server already has them. On a new server, get the archives back before starting the platform, then install them without Docker Hub:

```sh
set -a; . /etc/iitmandi-latex/backup.env; set +a
restic restore latest --target / --include "$IMAGES_DIR"
deploy/iitmandi/texlive/texlive-images.sh install   # loads from the archives
```

### Restore drill

Restore the latest snapshot on a separate test VM at least once a month, and before each upgrade. Then log in, open a few projects and compile them. A backup that has never been restored is not known to work.

### Monitoring

- `journalctl -u iitmandi-latex-backup.service` shows each run. A failed run marks the service as failed (`systemctl --failed`).
- The MongoDB dump in `STAGING_DIR` is an unencrypted copy of the database. Every run deletes it when it ends, also when the upload or the check fails, so only `.lock` stays there between runs.
- Set `HEALTHCHECK_URL` to have each successful run ping a monitoring check, which alerts when pings stop.
