# Disk runway and compile scratch (#118, #163)

## Scope

Refs #118 and #163. This records a read-only disk inventory of the Institute
server and a bounded compile scratch measurement in a disposable stack on the
same host. It changes no setting, deletes nothing and approves no deployment.
"Read in code" marks behaviour taken from the source at `013c3b7d01`, not
observed.

- **Candidate build:** `staging` at `013c3b7d01d6b4353c2b1f3ac967c5a3564f3003`,
  image `ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003`.
  The live container runs this image (deployed 2026-11-26 04:25 UTC; the
  container was last recreated on 2 December at 05:55 UTC).
- **Host:** the Institute server, an LXC guest with 48 CPUs and 61 GiB RAM.
  `/` is the ZFS dataset `default/containers/latex-deanacad`. `/srv/iitmandi-latex`,
  `/var/lib/docker` and `/var/lib/containerd` all live on it.
- **Inventory time:** 2026-12-07, 02:25 to 02:55 UTC; free space, image tags
  and snapshots read again at 07:00 to 07:15 UTC. Sizes are on disk (`du -k`,
  after ZFS compression) unless marked apparent. 1 GiB = 1024³ bytes; image and
  registry sizes are in GB as Docker reports them.
- **Live database:** aggregate storage statistics only (sizes and counts).

## Filesystem

At 02:53 UTC `df` reported 3.42 TiB size, 76.1 GiB used and 3,427 GiB
available. `operations/health.json` (02:25 UTC) agreed: 2.24% used, 3,424.9 GiB
free, no alerts. At 07:04 UTC `df` reported 95.8 GiB used and 3,407.6 GiB
available, and `health.json` (07:00 UTC) 2.73% used, 3,407.6 GiB free, no
alerts.

The dataset has no visible quota. On ZFS, `statfs` size is this dataset's usage
plus the pool's free space, so other datasets in the same pool can reduce our
free space without any change here. Absolute free space is the number to watch,
not the percentage.

## Inventory

### Project data (live)

| Item | On disk | Notes |
| --- | --- | --- |
| MongoDB data directory | 313 MiB (525 MiB apparent) | 250 MiB is diagnostic data (FTDC), 11 MiB journal, 42 MiB collections and indexes. |
| `sharelatex` database | 3.1 MiB total | 0.3 MB of documents, 2.3 MB of indexes, 46 collections. |
| Replica-set oplog | 61 MiB stored, 330 MiB logical | **Capped at 50 GiB logical** (`maxSize` 53,687,091,200). Covers 928 hours, back to 2026-10-29 10:44 UTC. |
| History store (`data/app/data/history`) | 1.9 MiB | 200 files. Holds binary files and every version; not counted by the storage quota. |
| Redis (`data/redis`) | 3.2 MiB (11 MiB apparent) | AOF persistence. |

Counts from the newest scheduled snapshot: 5 users, 23 projects, 60 documents.

### Temporary builds (live)

| Item | On disk | Notes |
| --- | --- | --- |
| `data/app/data/compiles` | 0.2 MiB | 1 project directory. |
| `data/app/data/output` | 0 | Empty. |
| `data/app/data/cache` | n/a | tmpfs, 256 MiB, RAM only. |
| `data/app/tmp` | 26 KiB | Uploads in progress. |
| Sandbox compile containers | 0 | None present at inspection. |

### Images

| Item | Size | Notes |
| --- | --- | --- |
| App image tags kept on the host | 13 tags, 29 Oct to 26 Nov | `deploy.py` never removes an image. |
| One app image (registry, compressed) | 3.83 GB | Same for every tag. |
| Compressed layers shared by none of the earlier tags | 11.66 GB across all 13 | A typical deploy added 0.86 GB of new compressed layers; 3 of 12 deploys added only 0.04 GB. |
| Docker's unique size per app tag (unpacked) | 3.8 to 5.0 GB | Containerd snapshotter accounting; approximate. |
| Base compile image `iitmandi/texlive-pi:2026.1` | 7.13 GB | Shared by every app tag. |
| Whole containerd store (all 40 images on the host) | 45.0 GiB (61.0 GiB apparent) | Includes test images that are not part of the live service. |

### Local backups and migration leftovers

| Item | On disk | Notes |
| --- | --- | --- |
| `backups/scheduled` | 13.2 MiB | 14 snapshots, 23 Nov to 6 Dec. Newest is 1.15 MB: app 1.03 MB, MongoDB 72 KB, Redis 47 KB. |
| Migration backups (29 Oct) | 7.0 MiB | Four folders under `backups/`. |
| `deploy/` | 8.0 GiB | 7.66 GB is two image tarballs from the 29 October migration (`app-full.tar`, `final-full.tar`, owned by root); 0.97 GB more in two smaller tarballs; 19 small configuration copies. |

### Not the live service, same filesystem

| Item | On disk | Notes |
| --- | --- | --- |
| `/var/lib/docker` | 26.7 GiB | Almost all Docker volumes of disposable test stacks: two image-builder caches (14.8 GB and 17.7 GB as Docker reports them), one nested Docker (6.0 GB), test databases. |
| Disposable test work folders | 2.3 GiB (3.7 GiB at 07:10 UTC) | Under the deploy user's home. |

## Growth history

| Source | Reading | Rate |
| --- | --- | --- |
| Health monitor journal (logged only on alert changes) | 2026-12-02 06:00 UTC: 3,466.7 GiB free. 2026-12-07 02:25 UTC: 3,424.9 GiB free. | 41.7 GiB in 4.85 days, about 8.6 GiB/day. No deploy happened and backups grew by under 1 MB in that window, so disposable test stacks used it, not the live service. |
| `health.json`, same morning | 2026-12-07 02:25 UTC: 3,424.9 GiB free. 07:00 UTC: 3,407.6 GiB free. | 17.3 GiB in 4.6 hours, about 3.8 GiB/hour. Eleven disposable test stacks were up at 07:02 and two test images (9.3 GB each as Docker reports them) had been built since 02:00, this measurement included. The newest snapshot did not change. |
| Scheduled snapshots | 0.77 MB on 23 Nov to 1.15 MB on 6 Dec; projects 18 to 23, documents 53 to 60. Freeze 2.73 to 3.49 s. | About 0.03 MB/day. |
| Oplog | 61 MiB stored over 38.7 days | 1.6 MiB/day stored, 8.5 MiB/day logical, until the 50 GiB cap. |
| App images | 13 deploys in 28 days, none since 26 Nov | About 0.86 GB compressed download plus its unpacked layers per deploy. |

No longer-term disk history exists: the monitor overwrites `health.json`
every five minutes and logs a reading only when its alert list changes.

Every measured change in free space came from test work on this host, not
from the live service. Disposable stacks on the production filesystem are the
largest and fastest-moving use of disk today.

## Compile scratch (#163)

### Method

A disposable stack (`wf-s118`, bound to 127.0.0.1 only) ran the candidate image
with `deploy/server/server.env` and the live capacity override: 8 compile slots,
2 paused at most, 1 CPU / 1.5 GiB / 256 processes per compile, 120 s compile
timeout. Sixteen generated test accounts signed in through the web app; the
queue runs one compile per user, so each account compiled its own projects.

Sandboxed compiles ran in a private Docker daemon inside the stack, with the
same TeX Live image loaded into it. This is deliberate. CLSI kills every paused
container named `project-*` on its Docker daemon 10 s after it starts, and
every hour removes `project-*` containers older than an hour unless it compiled
that project itself within the hour (`services/clsi/app/js/DockerRunner.mjs`,
`killPausedContainers` and `destroyOldContainers`). A test stack that shares the
host's Docker socket would therefore remove the live service's compile
containers. The private daemon was capped at 6 CPUs, so the 8 one-CPU slots
were oversubscribed: compile times below are not capacity results.

A sampler read compile directories, output builds and the writable layers of
sandbox containers every second (on-disk and apparent bytes). The documents
were generated per project:

| Kind | Content | Engine | Output |
| --- | --- | --- | --- |
| article | 36 pages, `fontspec`, Calibri | starts on pdfLaTeX, switches to XeLaTeX | 27.8 KB PDF |
| report | 162 pages, `lipsum`, 12 TikZ figures, BibTeX with 40 entries | pdfLaTeX | 0.47 MB PDF |
| figures | five incompressible 800×800 PNGs (9.6 MB) | pdfLaTeX | 9.6 MB PDF |
| lua | 29 pages, `fontspec`, TeX Gyre fonts, `\directlua` | LuaLaTeX | 0.12 MB PDF |
| long | 3,000 TikZ pages; never finishes in 120 s | pdfLaTeX | partial |

### Results (2026-12-07, UTC)

| Phase | What ran | Outcome | Scratch at end of phase (on disk) |
| --- | --- | --- | --- |
| Baseline 02:57 | nothing | | 0 |
| Completion 02:58 | 8 users, 8 new projects (2 of each kind but long), at once | 8 success, 55.6 to 130.5 s (first compile in a new sandbox; XeLaTeX and LuaLaTeX build font caches) | 69.6 MiB: compile dirs 40.8, output 22.3 (8 builds), containers 6.6 |
| Repeat 03:01 | the same 8, twice more | 16 success, 21.0 to 110.6 s | 92.0 MiB: compile dirs 40.8 (unchanged), output 44.6 (16 builds, 2 per project), containers 6.6 |
| Overflow 03:04 | 16 users at once against 8 slots: the 8 warm projects and 8 new ones | 11 success (100.7 to 294.6 s); 5 returned `timedout` at 465 s although their PDFs were complete | **peak 141.2 MiB at 03:10:56** (156.1 MiB apparent); end 122.6 MiB: compile dirs 42.7 (11 dirs), output 66.8 (24 builds), containers 13.1 |
| Cancellation 03:12 | 2 long compiles stopped about 20 s in; 1 left to time out | stopped: `terminated` at 35.8 s and 42.9 s, partial PDFs 0.48 and 1.40 MB kept; timeout: `timedout` at 136.6 s, partial PDF 6.67 MB | 139.4 MiB: compile dirs 51.0 (14 dirs), output 75.2 (27 builds), containers 13.1 (19) |
| Clear cached files 03:15 | `DELETE /project/:id/output` on all 19 projects | all HTTP 200 | compile dirs 51.0 MiB to **0 within 1.3 s**; output 75.2 MiB (27 builds) and 19 stopped containers (13.1 MiB) **not removed** |
| Age-based cleanup 03:16 to 07:02 | nothing; stack left idle, sampler running | Output builds removed by five sweeps from 04:32:57 to 04:46:04: the first 93 min after the first builds, the last 91 min after the last compile. All 19 containers removed together at 04:56:21, 101 min after the last compile; the hourly sweep before it (about 03:56) removed none | **0 from 04:56:22**, still 0 at 07:02:31 (3 h 47 min after the last compile) |

What the readings show:

- **Per project, scratch is about the project's files plus three copies of its
  output:** one in the compile directory and up to two builds in `output`. Each
  figures project held 18.5 MiB in two builds, and the two figures projects
  account for about 38 of the 40.8 MiB of compile directories (9.6 MB of images
  plus a 9.6 MB PDF each). A recompile does not grow the compile directory; `output` stopped at
  two builds per project.
- **Only LuaLaTeX leaves data in the sandbox container:** 6.85 MB of font cache
  per LuaLaTeX project. pdfLaTeX and XeLaTeX containers kept 0 bytes.
- **The queue bounds concurrency, not retention.** At most 8 compiles ran, but
  every project compiled recently keeps its directory and builds until cleanup.
- **Stopping or timing out keeps a partial PDF** and the compile directory.
- **Clear cached files** removes the compile directory at once. It leaves the
  output builds and the container to the age-based cleanup.
- **The age-based cleanup needs no restart or request.** Scratch was back to
  0 bytes 101 minutes after the last compile and stayed there.

Cleanup lifetimes:

| Part | Observed | Rule in code at `013c3b7d01` |
| --- | --- | --- |
| Output builds | Removed about 90 to 94 min after each was written | Builds older than 90 minutes, at most 2 per project, removed by a sweep scheduled 1 minute after the oldest build reaches 90 minutes (`OutputCacheManager.js`) |
| Sandbox containers | Removed 101 min after their last compile | Containers older than an hour and unused for an hour, removed by an hourly sweep that starts 0 to 5 minutes after CLSI (`DockerRunner.mjs`). Worst case just under 2 hours after the last compile |
| Compile directories | Not observed: Clear cached files had already removed them | 24 hours without a compile, checked every 10 minutes; shortened by 10% per check while free space is below 10%, down to 12 hours (the one-day project cache in `services/clsi/config/settings.defaults.cjs`, enforced by `ProjectPersistenceManager.js`) |

Separate from disk: the 5 overflow compiles that returned `timedout` with
complete PDFs logged `graceful stop failed ... container stopped/paused ... is
not running` at the moment of the timeout, and their compile directories were
removed. This happened on an oversubscribed test daemon and is recorded here
for the compile stability work, not diagnosed.

### Scratch for the launch cohort

Assumptions, not measurements: up to 200 accounts (the elastic editor limit),
each compiling up to two projects a day; a thesis-sized project of 20 MB of files
with a 10 MB PDF; every project compiled within the same 90 minutes (worst case
for output builds).

| Part | Lifetime | Estimate |
| --- | --- | --- |
| Compile directories (files + one output) | 24 h after the last compile | 400 × 30 MB = 12 GB |
| Output builds (two outputs) | 90 min | 400 × 20 MB = 8 GB |
| LuaLaTeX container caches | 1 to 2 h | 400 × 7 MB = 2.8 GB |
| **Total, worst case** | | **about 23 GB** |

Compile scratch is therefore under 1% of today's free space and clears itself
within a day. It is not what limits the runway.

### Compile directory expiry observed (2026-12-12)

The 7 December run read the 24-hour expiry of compile directories in code. On 12 December it was observed, on a disposable stack on `ghcr.io/acadsecy/iitmandi-latex-server:aa8c2a555a83…` in a cloud container, with [`fixtures/compile-scratch-163/expiry-check.py`](fixtures/compile-scratch-163/expiry-check.py).

**Method.** Nothing went through the web app, so no account, project or database record was made.
1. Compiles of three made-up projects, A, B and C, were sent straight to the compile service inside the app container, as the web app sends them.
2. The modification time of A's compile directory was set to 25 hours ago and B's to 23 hours ago. C was left alone.
3. The script polled every 2 seconds until A was gone, then compiled A and B again and cleared all three with the compile service's own clear request.

**Results** ([`evidence/compile-scratch-163-expiry-12dec.jsonl`](evidence/compile-scratch-163-expiry-12dec.jsonl), UTC):

| Time | What happened |
| --- | --- |
| 07:29:41 | Compile service started. Its metrics gave an expiry of 24.0 hours, with 10.54% of the disk free, just above the 10% at which the expiry shortens. |
| 07:54:03 | A, B and C compiled (0.4 to 1.8 s), 48 KiB each |
| 07:54:04 | A backdated by 25 hours, B by 23 hours |
| 07:59:47 | **A removed**, at the sweep due at 07:59:41: the service sweeps every 10 minutes from its start. B and C kept. |
| 07:59:48 to 07:59:49 | A and B compiled again without errors, each into a new compile directory |
| 07:59:49 to 07:59:50 | The clear request answered 204 for each. The compile directories went at once. The output builds stayed for their 90-minute cleanup, as on 7 December. |

**What this shows.**
- A compile directory older than the expiry is removed at the next 10-minute sweep, with no restart or request.
- A directory younger than the expiry is kept.
- A project whose directory was removed compiles again normally.

**Builds left while the service was stopped.** The same stack held output builds from 11 December, more than 16 hours old, because it had been stopped since then. On start, the compile service queues every output directory for cleanup at a random time within the next 90 minutes (`fillCache` in `OutputCacheManager.js`). The app was restarted at 08:34:02 to load a new frontend bundle, with 12 builds older than its first start still there. One of them went between 08:38:27 and 08:42:22, with no request. The cloud container stopped at about 08:49, before the rest were due, by about 10:05.

**Not observed:**
- the shortened expiry below 10% free disk;
- every old output build going within 90 minutes of a start.

## Runway

Free space was 3,427 GiB at 02:53 UTC and 3,408 GiB at 07:00 UTC on
7 December. The app's storage reserve (15%) starts at about 525 GiB free, so
about 2,880 GiB can be used before flexible storage stops.

Long-lived usage grows with the data, roughly:

    live data D (MongoDB + history + Redis, plus files not counted by quotas)
    + 15 × S  local snapshots (14 kept + 1 being written; S = compressed size of D)
    + up to 50 GiB oplog
    + about 4 GB per kept app image
    + compile scratch (bounded above)

PDFs and images barely compress, so for a real cohort S is close to D, and the
14 local snapshots, not the live data, dominate.

| Scenario | Live data | Local snapshots | Other | Fits before the 15% reserve? |
| --- | --- | --- | --- | --- |
| Today | under 0.4 GiB | 13 MiB | 50 GiB oplog cap, 13 images | Yes |
| 200 accounts × 50 MB, history doubling it (assumption) | 20 GB | about 300 GB | same | Yes, about 10% of usable space |
| 200 accounts all at the 500 MB base quota, history doubling it | 200 GB | about 3 TB | same | **No**: exhausts the 2,880 GiB before the reserve |
| Accounts using the 5,000 MB flexible maximum | up to 1 TB | cannot be held locally | | **No** |

At the rate measured over 2 to 7 December (8.6 GiB/day, mostly test stacks),
the 15% reserve is about 11 months away. At the rate of the morning of
7 December (3.8 GiB/hour, about 90 GiB/day, with eleven test stacks up) it is
about a month away, so test work on this host must be cleaned up as it
finishes. Apart from test work, the real limit is local snapshot
retention once each snapshot passes a few tens of GB, which is also when the
backup freeze and the 2 GiB restore-check scratch stop fitting
(`operations/README.md`).

## Proposed thresholds

Measured on the filesystem that holds `/srv/iitmandi-latex`, as `monitor.py`
already reads it every five minutes. "Free" is available space from `statfs`.

| Level | Trigger | Response | Who, how fast |
| --- | --- | --- | --- |
| Notice | Free below 1,000 GiB; or 7-day average use above 25 GiB/day; or newest snapshot above 25 GiB | Review this inventory. Keep the current, previous and base images and remove older app tags. Remove finished disposable test stacks. Decide on the migration tarballs (8.0 GiB, need root). | Owner, next working day |
| Alert | Free below 20% of size (about 700 GiB today; `monitor.py` already alerts at 80% used) or below 200 GiB, whichever is larger | Stop disposable stacks and image builds on this host. Cut local snapshot retention or move snapshots off the host. Ask the host administrator for space. | Owner, within 4 working hours |
| Stop (automatic, in code) | Free below 15% (about 525 GiB) | The app lets only users under their 500 MB base quota add files. Announce it to users. Deploy only fixes. | App; owner announces the same day |
| Hard stop | Free below 50 GiB | Stop the deploy timer and put the site in maintenance before MongoDB checkpoints, the oplog or a Redis rewrite run out of space. Existing guards: deploy refuses below 15 GiB, backup below 20 GiB. | Owner, immediately |

Until December 2026 `monitor.py` alerted at 80% used or 20 GiB free; the levels of this table are in it now, see `deploy/server/operations/README.md`. The proposal keeps the
80% alert, raises its absolute floor to 200 GiB and adds the notice and hard
stop levels. Changing `monitor.py` is left to #23 with alert delivery.

## Response owner

- **Owner:** Aditya, who owns Institute server operations and capacity (#94,
  #21 to #25).
- **Gaps only a person can close:**
  - Name a second responder for when the owner is unavailable.
  - Nothing reaches a person yet: `monitor.py` writes `health.json` and the
    system journal only, and alert delivery is #23. Until it lands, the owner
    checks `/admin/capacity` or `health.json` daily during the launch window.
  - Name the host administrator for the ZFS pool, and ask for a reservation for
    this container so other datasets cannot take its free space.
  - Approve removing old image tags and the root-owned migration tarballs.
  - Off-host backups (#24) before local snapshot sizes reach the
    notice level.

## Reproduce

The files used are in `doc/testing/fixtures/compile-scratch-163/`. On a host with
Docker, from that folder:

1. `export SCRATCHDIR=$PWD/run` and create `run/sock`, `run/app` and
   `run/results`. Write `secrets.env` with `OVERLEAF_INVITE_TOKEN_SECRET` and
   `OVERLEAF_SESSION_SECRET` (random hex), and `run/creds` with one
   `email password` line per test account. Do not commit either.
2. `docker compose -p scratch-163 up -d dind`, then load the compile image into it:
   `docker save iitmandi/texlive-pi:2026.1 | docker exec -i scratch-163-dind docker -H unix:///sock/docker.sock load`.
3. `docker compose -p scratch-163 up -d`, wait for `http://127.0.0.1:18163/status`,
   then register the accounts:
   `docker cp create-users.mjs scratch-163-app:/tmp/ && docker exec -i -w /overleaf/services/web scratch-163-app node /tmp/create-users.mjs < run/creds`.
4. Start the sampler: `docker exec scratch-163-dind apk add python3`, then
   `docker exec -d scratch-163-dind python3 /scripts/sample.py $SCRATCHDIR/app`.
5. Run the phases: `docker run --rm --network host -v $PWD:/scripts:ro -v $SCRATCHDIR/creds:/creds:ro -v $SCRATCHDIR/results:/results python:3.13-slim python3 /scripts/drive.py http://127.0.0.1:18163 /creds /results`.
6. `touch run/results/stop-sampler`, then `python3 summarise.py run/results`.
7. `docker compose -p scratch-163 down -v` and remove `run` (its files belong to
   uid 33 and root; remove them from a container).

The measured run used the same files with the stack name `wf-s118` and port
18118. Its records are in `doc/testing/evidence/`: `compile-scratch-163-events.jsonl`
(every phase, compile, stop and clear request) and
`compile-scratch-163-samples.csv` (the sampler output, every second until
03:17 UTC, then every change and one row per 5 minutes until 07:02 UTC, with a
UTC column added). `summarise.py` reads both when they are copied into one
folder as `events.jsonl` and `samples.csv`.
