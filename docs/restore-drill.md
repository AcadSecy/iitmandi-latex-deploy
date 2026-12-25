# Restore drill: the whole platform onto a separate host

Drill for #114 and #24, run on 7 December 2026 (UTC times below; IST is UTC
+5:30). A synthetic platform (host A) was backed up with the server's own
backup script, the snapshot was copied to an empty second host (host B), and
host B was brought up from it and checked in a browser.

## Result

| | |
| --- | --- |
| Recovery point | Snapshot `20261207T075616Z`: app writes paused at 07:56:16, everything captured by 07:56:44 |
| Data lost | None. An edit that was only in Redis when the snapshot was taken is in the restored editor, PDF, download and history |
| Restore, host with images | 230 s from an empty `/srv/iitmandi-latex` to `/status` answering (280 s with one extra check, see step 6a), then 34 s to the first login |
| Images, bare host | 525 s more: 451 s to pull the app and compile images from ghcr.io, 74 s for mongo, redis and glauth |
| Checks after boot | 13 of 13 passed in the browser, and the repository smoke test passed (list below) |
| Build | `ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003` (staging `013c3b7d01`) with mongo:8.0, redis:7.4-alpine, glauth v2.5.4 |
| Tooling | `deploy/server/operations/backup.py` and `verify-backup.py` from staging `013c3b7d01`, unchanged |

## Environment

Both hosts were Docker-in-Docker daemons (`docker:27-dind`, Docker 27.5.1,
Compose 2.33.0) on the Institute server, each with its own image store,
volumes and network, limited to 6 CPUs and 16 GiB. Inside each, the stack ran
from `deploy/server/docker-compose.yml` unchanged, with the capacity override
installed as on the Institute server. The server's fixed container names,
addresses and `docker pause iitmandi-latex` therefore reached only the drill's
own containers. The live containers, backups, cron jobs and deploy timer were
not touched.

What this does not show: both hosts share one machine, its disk and its
kernel, and that machine was busy (load average 13 to 22 during the drill).
Inside the nested daemons, starting a container took 7 to 30 s even for
`true`, so the container and MongoDB steps below are slower than they would
be on a host of their own. The data was small (about 280 KB in the
snapshot), so these times are a floor for the data steps, not an estimate
for the Institute's data.

Host A was laid out as `/srv/iitmandi-latex` on the Institute server: compose
directory 0700, its files 0600, the override 0664, and
`mongodb-init-replica-set.js` 0600 after the first start, as `deploy.py`
leaves it today (#166). Accounts: one local admin and three users in the test
LDAP directory (`b00001` to `b00003`), with generated passwords.

## Data on host A

`deploy/pi/smoke-test.py` passed on host A and left its three projects in the
admin account. Then, in a headless browser (`doc/testing/restore-drill/seed.py`):

1. `b00001` uploaded a project: `main.tex`, `body.tex`, `refs.bib` and a
   180,318-byte PNG (sha256 `563dc41c…`).
2. Typed edit one into `body.tex`, left the editor, flushed history and
   labelled that version "Before backup" (version 5).
3. Compiled it (success) and turned on link sharing. `b00002` joined with the
   read-only link.
4. Opened the editor again and typed edit two, then kept the editor open.

Just before the backup: edit one was in MongoDB (1 document), edit two was not
(0 documents) and was in one `doclines` key in Redis (66 keys in all).

## Backup on host A

`python3 operations/backup.py`, as root inside host A: exit 0.

| File | Bytes |
| --- | --- |
| `app.tar.gz` | 244,086 |
| `mongo.archive.gz` | 14,065 |
| `redis.rdb` | 12,878 |
| `compose.tar.gz` | 3,846 |
| `counts.json` | 34: `{"users":3,"projects":4,"docs":7}` |

The app was paused for **149.47 s** (the pause length in the manifest). Docker
events and file times show where it went: pause 07:56:16, MongoDB and Redis
captured by 07:56:22, the `tar` container for app files created at 07:56:40
and its output complete at 07:56:44, but Docker reported that container's exit
only at 07:58:45, and the app was unpaused then. A second run 18 minutes later
paused the app for **10.85 s**. The Institute server measured 2.69 s in #40.
`backup.py` gives up at 290 s, so on a slow Docker daemon the first figure is
not far from a failed backup. Users see a frozen editor for as long as the
pause lasts.

`verify-backup.py` (the Sunday check) on the same snapshot: `ok: true`,
counts equal, Redis RDB loads (44 keys at that time; keys with a TTL had
expired since the capture).

## Restore on host B

The snapshot directory was copied from host A to host B through a directory
both mount (0.16 s for 280 KB; a network copy of real data takes longer).
Host B had no `/srv/iitmandi-latex/compose` or data.

Images, as a replacement host gets them (`host-b-images.sh`): `docker pull` of
the app image named in the snapshot's `manifest.json` (444 s), then `docker
pull` of the compile image named in its `org.iitmandi.compile-image` label and
`docker tag` to `iitmandi/texlive-pi:2026.1`, as `deploy.py` does (7 s more:
all its layers are in the app image). mongo, redis and glauth were loaded from
the Institute server's cache (74 s). None of these images is in the snapshot.

Then `restore.sh` (all times from the same start, 08:03:02; step numbers match
`restore.sh` and `deploy/server/operations/README.md`):

| Step | Done at | Notes |
| --- | --- | --- |
| 1. Prepare host (Docker, account, folders, `deploy.py`, operations scripts, systemd units) | not run | skipped in this nested-Docker drill |
| 2. Check every file against `manifest.json` | +0 s | all five match |
| 3. Pull images | before start | done in `host-b-images.sh` above (525 s) |
| 4. `tar -xpzf compose.tar.gz -C /srv/iitmandi-latex` | +0 s | init script came back 0600; set 0644. `site-url.env` rewritten with host B's address |
| 5. `tar -xpzf app.tar.gz --numeric-owner` into `data/app` | +0 s | 12 files, 249,174 bytes |
| 6a. Redis as the staging README says, on a copy | +50 s | `dump.rdb` in a fresh directory, started with `--appendonly yes`: **0 keys**. Not part of the procedure; its 50 s are container start-up |
| 6b. Redis with AOF off, then `CONFIG SET appendonly yes` | +58 s | 51 keys; AOF written; `SHUTDOWN` |
| 7a. `docker compose up -d mongo` until healthy | +96 s | replica set primary, 0 restarts |
| 7b. `mongorestore --drop --oplogReplay --gzip --archive` | +200 s | counts equal to `counts.json`: 3 users, 4 projects, 7 docs |
| 8. `docker compose up -d` until `/status` answers | +280 s | Redis 48 keys |
| 9. Hold, deploy timer, crontab, first backup | not run | skipped in this nested-Docker drill |

The browser check logged in 34 s after step 8.

## Checks on host B

In a headless browser (`verify.py`), all passed:

- The session cookie `b00001` had on host A still worked on host B: Redis
  and the session secret come back with the snapshot, so nobody is logged
  out.
- `b00001` logs in with LDAP and the project is in the list.
- The editor shows edit one and edit two. Edit two was only in Redis.
- History has the "Before backup" label (1 label) and versions after it
  (latest version 6, label at 5), so edit two reached history after the
  restore.
- The history panel shows the label.
- Compile succeeds; the PDF (230,598 bytes) has edit two in it.
- The project zip has `figure.png` with the uploaded bytes (same sha256) and
  `body.tex` with both edits.
- `b00002`, who joined by link on host A, has the project and opens it.
- `b00003`, who had never logged in, opens the read-only link made on host A
  and gets in.

`deploy/pi/smoke-test.py` against host B: admin login, project list, new
project, compile, PDF and zip download, sandbox isolation, XeLaTeX switch,
LDAP login and a wrong password refused all passed.

Screenshots: [project list](../doc/testing/evidence/issue114-b-project-list.png),
[editor](../doc/testing/evidence/issue114-b-editor.png),
[history](../doc/testing/evidence/issue114-b-history.png),
[compiled](../doc/testing/evidence/issue114-b-compiled.png),
[collaborator](../doc/testing/evidence/issue114-b-collaborator.png),
[share link](../doc/testing/evidence/issue114-b-share-link.png), and
[host A before the backup](../doc/testing/evidence/issue114-a-editor-before-backup.png).

## What went wrong, and gaps

1. **The Redis step in the staging README loses Redis-only edits.** A lone
   `dump.rdb` with the service's `--appendonly yes` starts with 0 keys (step
   6a). Edit two would have been lost. #208 corrects the README with the same
   commands as step 6b.
2. **The snapshot carries `mongodb-init-replica-set.js` as 0600**, as on the
   Institute server today. On an empty data directory mongo (uid 999) cannot
   read it and the replica set is never created. Step 4 set it 0644 first.
   #208 makes `deploy.py` install it 0644 and the Sunday check report it.
3. **The site address has to change on a new host.** `site-url.env` in the
   snapshot holds the old address. The README only said to review host paths.
4. **Images are not in the snapshot.** On a bare host, pulling them took longer
   (525 s) than the whole data restore. ghcr.io must be reachable, or the
   images must be kept elsewhere. The pull can run while steps 2 and 4 to 7 run.
5. **The pause can be long.** 149.47 s on the first run here against 10.85 s
   on the second and 2.69 s on the Institute server. Every manifest records
   the pause length, but nothing reports a long one.
6. **Same-host only.** The snapshots are on the Institute server's own disk
   and are not encrypted. If that machine or its disk is lost, so are the
   backups. The restic tooling in `deploy/iitmandi/backup` is written for a
   Toolkit install (it reads the Toolkit's `config/overleaf.rc`) and does not apply to
   the server's Compose layout. There is no off-host copy of the server today.
7. **The scripts installed on the Institute server are older than staging.**
   `backup.py` and `verify-backup.py` in `/srv/iitmandi-latex/operations` are
   the versions from before the #40 review (they still use
   a hashing call that needs Python 3.11, and the earlier unpause handling). What they capture
   is the same. They should be reinstalled when #208 is merged.
8. Minor: `backup.py` prints the container name twice (from `docker pause`
   and `docker unpause`) before its JSON line, so its output is not one JSON
   document.
9. Sessions survive a restore. That is what you want after a hardware loss.
   After a security incident, change the session secret in `secrets.env` and
   clear the sessions before reopening.
10. **Host setup and schedules are not in the backup.** Docker, the deploy
    account, folders under `/srv/iitmandi-latex`, `deploy.py`,
    `/srv/iitmandi-latex/deploy/`, systemd units, operations scripts,
    `alert.env` and the crontab must be recreated (steps 1 and 9 of
    `deploy/server/operations/README.md`).
11. **CPU limit default.** `docker-compose.yml` defaults `LATEX_APP_CPUS` to 8.
    Docker refuses a limit above the host's CPU count. On a smaller replacement
    host, set `LATEX_APP_CPUS` in `compose/.env` to the host's CPU count or
    lower in step 4.

Not covered in the 7 December 2026 run: the cron schedule and reboot survival
(the backup was run by hand), a network copy of the snapshot, a dataset of the
Institute's size, git-bridge (not enabled), email, and the campus LDAP.

## Replacement virtual-machine drill (#114 and #157)

The workflow `.github/workflows/host-drill.yml` (started by hand with
`workflow_dispatch`) runs two separate Ubuntu 24.04 virtual machines one after
the other, each with its own kernel, disk and Docker. The old host installs the
released image, makes synthetic data with one edit only in Redis, and waits for
its own cron to make the daily backup. It is then switched off and deleted. The
new host runs step 1 (`doc/testing/restore-drill/vm/prepare-host.sh`), steps 2
to 8 (`doc/testing/restore-drill/restore.sh`), browser checks (`verify.py`),
step 9 (`doc/testing/restore-drill/vm/finish-restore.sh`), a reboot
(`doc/testing/restore-drill/vm/reboot.sh`), and browser and schedule checks
after the reboot. Reboot numbers go in
[`doc/testing/reboot-recovery-157/README.md`](../doc/testing/reboot-recovery-157/README.md).

Fill the table below from the passing run:

| Item | Passing run |
| --- | --- |
| Workflow run and date (UTC) | [25 December 2026](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/51813665223) |
| Released commit / image | `56823a6420` (release 21) |
| New host (Ubuntu, kernel, CPUs, memory, disk) | Ubuntu 24.04.5, kernel 6.8.0-155, 4 CPUs, 9.7 GiB, 75 GB free; Docker 29.1.3 |
| Scheduled backup stamp and `freeze_seconds` | `20261225T214502Z`, made by cron at 21:45 (the machine's clock had been set to shortly before); 1.77 s |
| Edits in MongoDB and Redis before and after backup | first edit in both, second edit only in Redis; the same after the backup |
| Step 1: host preparation (`prepare-host.sh`) | done 49 s after power on |
| Step 2: snapshot hashes match | yes |
| Step 3: image pulls (app, compile, mongo, redis, glauth) | 162 s, of which the app image 148 s |
| Step 4: compose restored and checked | under 1 s |
| Step 5: app files (files, bytes) | 17 files, 250,318 bytes |
| Step 6: Redis keys loaded with AOF off, AOF written | 64 keys, AOF written, 2 s |
| Step 7: MongoDB healthy and `mongorestore` counts | 10 s; 3 users, 8 projects, 12 docs, as in the snapshot |
| Step 8: `/status` elapsed time and Redis keys | 192 s after the start of the restore, 242 s after power on; 64 keys |
| Browser checks after restore (including session kept, PDF bytes, zip sha256) | all passed, 266 s after power on |
| Step 9: hold, deploy timer, crontab, first backup state | done; the first backup succeeded |
| Reboot and post-reboot checks | see [`doc/testing/reboot-recovery-157/README.md`](../doc/testing/reboot-recovery-157/README.md) |

Still not covered by this drill: a dataset of the Institute's size, a copy over
the Institute network, git-bridge (not enabled), email, and campus LDAP.

## Repeating it

For the virtual-machine drill, run the **Host drill** workflow
(`.github/workflows/host-drill.yml`) from the Actions tab with
`workflow_dispatch`. Leave `commit` empty to test the newest commit on
`staging`, or give a 40-character released commit.

For the earlier nested-Docker drill, the scripts are in
`doc/testing/restore-drill/`. On a machine with Docker,
a working directory holding this repository's `deploy/server` (as `server/`),
`deploy/pi` (as `pi/`) and those scripts (as `drill/`):

```sh
cd WORKDIR
STACK=wf-d114-a PORT=18114 WORK=$PWD docker compose -p wf-d114-a -f drill/dind-compose.yml up -d --wait
STACK=wf-d114-b PORT=18024 WORK=$PWD docker compose -p wf-d114-b -f drill/dind-compose.yml up -d --wait
docker save "$IMAGE" iitmandi/texlive-pi:2026.1 mongo:8.0 redis:7.4-alpine glauth/glauth:v2.5.4 \
  | docker exec -i wf-d114-a-dind docker load
sh drill/host-b-images.sh
docker exec wf-d114-a-dind env IMAGE="$IMAGE" PUBLIC_URL=http://127.0.0.1:18114 sh /work/drill/host-a-setup.sh
# seed.py and verify.py need a Playwright image with the Python package:
# mcr.microsoft.com/playwright/python:v1.52.0-noble plus pip install playwright==1.52.0
docker run -d --network host -v "$PWD:/work" -e BASE=http://127.0.0.1:18114 PLAYWRIGHT-IMAGE python3 /work/drill/seed.py
# when signal/ready exists:
docker exec wf-d114-a-dind sh -c 'cd /srv/iitmandi-latex && python3 operations/backup.py'
touch signal/backup-done
# copy backups/scheduled/STAMP from host A to /srv/iitmandi-latex/backups/restore/ on host B, then
docker exec wf-d114-b-dind sh /work/drill/restore.sh STAMP http://127.0.0.1:18024
docker run --rm --network host -v "$PWD:/work" -e BASE=http://127.0.0.1:18024 PLAYWRIGHT-IMAGE python3 /work/drill/verify.py
STACK=wf-d114-a PORT=18114 WORK=$PWD docker compose -p wf-d114-a -f drill/dind-compose.yml down -v
STACK=wf-d114-b PORT=18024 WORK=$PWD docker compose -p wf-d114-b -f drill/dind-compose.yml down -v
```

Passwords and the share token stay in `secrets/` (0700) and are never printed.
