# Redis restart and recovery (#159)

Redis holds every session, the edits the server has acknowledged but not yet
written to MongoDB, the project history queue and the editor places. This drill
restarts or crashes Redis while one person types and a compile runs, and checks
that acknowledged text survives, and how sessions and the compile queue recover.

**Result:** acknowledged text was intact after every restart, crash and outage:
the SHA-256 of the server copy was identical before and after (or, where new
lines were already arriving, still began with the same acknowledged text), and
the final copy was identical in the editor, after a reload, in the ZIP and in
MongoDB. Sessions were kept. The
compile queue needed no recovery. Lines typed while Redis was away were saved
after outages of up to 30 seconds. After outages of 60 seconds and longer the
editor gave up on them (it waits 45 seconds for an edit to be acknowledged),
showed **Out of sync**, and the unsaved lines survived only in that dialog.

## Environment

- 7 December 2026, disposable Compose stack `wf-d159` on the Institute server
  (127.0.0.1 only), never the live containers.
- App image `ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01` (image ID
  `c1085c823661`), the image the live service runs. Redis `redis:7.4-alpine`
  7.4.12 (image ID `b87c83ab5821`, same as live) with the live settings:
  `--appendonly yes --appendfsync everysec`, no eviction, data on a volume.
  The repository's `deploy/server/server.env` (four compile slots, editor
  places 15/25).
- Differences from live: local sign-in instead of LDAP, compiles in a private
  Docker daemon, 6 CPUs / 8 GB for the app. For the `restart`, `kill` and
  `outage` runs redis-server ran under a small loop inside its container (see
  [the harness](redis-restart-159/README.md)), so Docker's own stop and start
  time, which varied with the host's load, is not part of those numbers.
- The `intermittent-connection-improvements` split test is off (`default`), as
  on any Community Edition server without split tests: an edit that is not
  acknowledged within 45 seconds ends in Out of sync, and no local backup of
  unsaved text is kept.

## What one run does

1. Two test accounts sign in; each gets a new project. User 1's `main.tex`
   counts to 60,000,000 in TeX, so a compile runs for about a minute. User 2
   makes one edit and then leaves the project alone.
2. User 1 types lines A1 to A3 and waits until the document updater holds them
   (acknowledged). User 1 starts a compile. About seven seconds into it the
   server copy of both documents is hashed. At that moment MongoDB still had
   the older text for both: the acknowledged text existed only in Redis.
3. Redis is restarted, crashed or held down. Meanwhile user 1 types B1 to B3,
   user 2 asks for a compile, and a fresh page load is made with user 1's
   session.
4. As soon as Redis answers, both documents are hashed again. Then user 1 types
   C1 to C3, both users compile again, and the run checks: sessions with the
   original cookies, the server copy against the editor, a reload, the ZIP and
   MongoDB (after the ZIP download flushes it), and that no line is missing or
   doubled.
5. Throughout, each user's compile queue status is requested every half second
   with the user's own session, and the document updater's and real-time's
   Redis health checks are polled every 0.2 seconds.

## Results

| Run | Redis away | Lines typed while Redis was away | Server copy before → after (SHA-256) | Requests during the outage | Long compile running across it | Services restarted |
| --- | --- | --- | --- | --- | --- | --- |
| `restart` (clean shutdown) | 0.8 s | Saved 1.4 s after the last one | user 1 `20675e7f` → `20675e7f`, user 2 `fd55b70c` → `fd55b70c` | 3 queue polls per user, none failed, slowest 1.2 s | Succeeded, 56 s | None |
| `kill` (SIGKILL) | 0.5 s | Saved 1.4 s after the last one | user 2 `18cf8867` → `18cf8867`; user 1 still began with A1 to A3 | 5 polls, none failed, slowest 2.1 s | Succeeded, 61 s | None |
| `outage 30` | 30.6 s | Saved 3.8 s after Redis was back | user 1 `a81da432` → `a81da432`, user 2 `02368461` → `02368461` | 21 of 63 polls failed (HTTP 500), slowest 21 s; compile request and page load HTTP 500 | Ended as timed out after 215 s (see below) | document-updater |
| `outage 60` | 60.8 s | **Not saved**: Out of sync after 47 s; all three lines were in the dialog's local copy | user 1 `a81da432` → `a81da432`, user 2 `02368461` → `02368461` | 86 of 122 polls failed (HTTP 500), slowest 32 s; compile request and page load HTTP 500 | Answered when Redis came back; not shown because the editor had been reloaded | document-updater, real-time |

`restart`, `kill` and `outage` ran with redis-server under the restart loop.
Hashes are the first eight hex digits of SHA-256 of `main.tex` as the document
updater served it just before Redis went away ("before") and as soon as Redis
answered again ("after"); full values are in the run output.
In every run the final text of user 1 contained each acknowledged A line, each
saved B line and each C line exactly once, and the editor, a reload, the ZIP
and MongoDB all had the same hash as the server copy (`restart` and `kill`
`f647f138` and `2b11fde4`, `outage 30` `7316fed6`, `outage 60` `0d9924e4`).
User 2's ZIP and MongoDB copy matched its hash from before the outage.

What the editors showed (from the page, sampled every 0.2 s):

- `restart`, `kill`: nothing. Typing continued and the compile button kept
  showing the running compile.
- `outage 30`: "Lost Connection, Reconnecting" at 11 s, "Saving main.tex… (N
  seconds of unsaved changes)" from 16 s, "Connection lost with unsaved
  changes. Don't reload or close this tab." at 32 s, all cleared at 35 s.
- `outage 60`: the same until 47 s, then the **Out of sync** dialog. Reload
  editor brought the editor back 13 s later, once Redis answered. About 23 s
  after Redis came back, real-time restarted and both editors showed "Lost
  Connection" again for about 10 s.
- User 2, who asked for a compile at 3 s: "Server Error, something went wrong
  and your project could not be compiled" in the logs pane in both outages,
  until the next Recompile.

Screenshots from the `outage 60` run:
[Out of sync with the unsaved lines in the local copy](redis-restart-159/out-of-sync-after-60s.png),
[a page load while Redis was away](redis-restart-159/page-load-during-outage.png),
[user 2's compile requested while Redis was away](redis-restart-159/compile-requested-during-outage.png).

Earlier runs on the same stack, with Redis stopped and started by Docker:

| Run | Redis away | Lines typed meanwhile | Acknowledged text | Notes |
| --- | --- | --- | --- | --- |
| `docker restart`, three times | 4.4 s, 5.2 s, 1.3 s | Saved within 6 s of Redis being back | Final `592122fa` (twice) and `f647f138`, the same in server copy, editor, reload, ZIP and MongoDB | Compiles requested during them waited and succeeded |
| `docker kill`, `docker start` 15 s later | 28 s | Saved 30 s after typing, 4 s after Redis was back | All lines present once; reload, ZIP and MongoDB identical (`d9b83a9f`) | Compile request and page load HTTP 500 after 18 s; document-updater restarted |
| `docker restart` that Docker took 94 s to finish | 94 s | Not saved: Out of sync | user 1 `20675e7f` → `20675e7f`, user 2 `fd55b70c` → `fd55b70c` | document-updater and real-time restarted |
| `docker kill`, then a `docker start` that took over 30 s and was cancelled | 7.5 min, until started by hand | Not saved: Out of sync; lines in the dialog | user 1 `f5a56b78`, user 2 `18cf8867`, unchanged when Redis came back | The reloaded editor did not open within 120 s while Redis was down |

At the end every one of the 18 drill projects was flushed to MongoDB and
compared with its last recorded hash: all 18 matched, including projects that
had sat in Redis through all the later restarts and crashes.

The long compile counts to 60,000,000 and took 39 to 116 s when nothing was
restarted, depending on the host's load (load average up to about 45 on 48
CPUs from other work). Two compiles ended at the 120-second compile limit: the
one running across `outage 30` and the first one after `outage 60`. The
compile service does not use Redis, and the same document compiled
successfully across the 28-second outage, so these runs do not show whether
the outage or CPU contention caused those two timeouts.

## Sessions

Sessions are Redis keys and are written to the append-only file, so restarts
and crashes kept them: the `sess:*` count was the same before and after every
run, both users stayed signed in with their original cookies (`/user/settings`
returned 200 at the end), and nobody was asked to log in again.

While Redis is away, every signed-in request waits for it, because the
session is read from Redis first; the Redis client gives up on a command after
20 reconnection attempts. Outages of a few seconds therefore only delay
requests (slowest 2.1 s). Longer ones make page loads and API calls fail with
HTTP 500, after about 18 seconds when Docker had stopped the Redis container
and after 1.4 to 8 seconds when only the Redis process was down. The 500 page
is then served without styling and with an empty contact address, because the
request fails before the page settings are loaded. Requests made after Redis
is back succeed at once: the first queue poll after it answered succeeded
within 0.6 to 1.7 seconds, and no request failed after that.

## Compile queue

The queue (slots, waiting and paused compiles) is kept in the web process's
memory, not in Redis, so a Redis restart neither empties nor corrupts it.

- A compile that is already running when Redis goes away keeps its slot and
  keeps running (the compile service does not use Redis). It succeeded across
  every outage up to 28 seconds and across the 94-second one; across the
  30-second outage it ended at the compile time limit, and across the
  60-second one its answer came once Redis was back (see Results). Its slot
  was freed each time.
- A compile requested while Redis is away does not reach the queue: the check
  for a compile within the last second is a Redis command, so the request
  fails with HTTP 500 (after 7 to 18 seconds) and the logs pane shows "Server
  Error". The next Recompile works.
- After each run the queue reported `running: 0, waiting: 0` for both users.
  No slot was left taken.
- Editor places (the 15/25 editor limit) are a Redis sorted set; both holders
  were still there after every restart. If Redis cannot be reached the module
  lets people in rather than locking them out.

## Why longer outages lose typing

The editor keeps an edit until the server acknowledges it and resends it after
reconnecting. If an edit is still not acknowledged after 45 seconds, the editor
stops, shows **Out of sync** and locks the document; **Show Local File
Contents** displays the unsaved text, and **Reload editor** discards it. In the
60-second, 94-second and 7.5-minute runs all unsaved lines were in that
dialog; acknowledged text was not affected. Before that, from about 30
seconds, the editor warns "Connection lost with unsaved changes. Don't reload
or close this tab."

In every outage of 28 seconds or more the document updater exited on an
uncaught Redis error, and in those of 60 seconds or more real-time did too.
The container's process supervisor started them again within seconds and the
first edits after Redis came back were accepted, but their logs fill with
errors, and when real-time restarts every open editor shows "Lost Connection"
once more.

## Risks this drill did not remove

- `appendfsync everysec` means a hard crash of the host or of Redis can lose
  up to about one second of writes, including acknowledged edits. No drill run
  lost any; a crash at a less lucky moment could.
- Acknowledged text stays only in Redis until something writes it to MongoDB.
  Its history updates also wait in Redis, until the 20-minute history job
  writes queues older than six hours (or the project is flushed). Leaving a
  project queues the write to MongoDB, but this server never processes that
  queue: the document updater's continuous background flush is off (its
  default) and no cron job calls its endpoint for flushing queued projects.
  Documents are written when
  someone downloads a ZIP, a full compile sync runs, or the hourly
  deactivation job archives a project untouched for seven days. On the live
  service on 7 December (aggregate counts only) four documents were loaded in
  Redis, none had unwritten edits, and 25 queued flush requests had never been
  processed, the oldest about 40 days old. Losing the Redis data, rather than
  restarting it, would lose any edits not yet written. The nightly backup
  includes a Redis snapshot.
- On the shared host, busy with other disposable stacks at the time, Docker
  took from 1.1 s to 94 s for the same `docker restart` of the drill's Redis,
  and once a `docker start` that took over 30 seconds was cancelled by its
  caller and left Redis stopped. Docker's own time decides how long a real
  restart interrupts editing.

## Restarting Redis on the live service

Use `docker compose restart redis` in `/srv/iitmandi-latex/compose`, which
stops Redis cleanly (the append-only file is synced and a snapshot saved), at a
quiet time, and let it finish however long Docker takes. Then check
`docker compose ps` and that the editor opens. A restart that completes within
a few seconds is invisible apart from a short delay; one that takes more than
45 seconds costs whatever people typed during it. Never use `docker kill` on
Redis, and never remove its data directory or volume.

## Follow-ups for a person to decide

1. Whether to process the deferred flush queue (switch on the document
   updater's continuous background flush in `server.env`, or add a cron job),
   so that acknowledged text reaches MongoDB a few minutes after people leave a
   project. Not changed here; it was not
   exercised in this drill.
   Exercised on 25 December 2026, see below.
2. The 500 page shown while Redis is away has no styling and an empty contact
   address.
3. Whether to enable the editor's offline improvements (10-minute wait and a
   local backup of unsaved text). That stores private source in the browser and
   needs the reviewed design asked for in #51.
4. Done: the live Redis was restarted at a quiet time on 25 December 2026.
   See [The live service, 25 December 2026](#the-live-service-25-december-2026).

## Writing text to MongoDB after people have left

`CONTINUOUS_BACKGROUND_FLUSH=true` makes the document updater look at its queue
every second. A project that everybody has left for three minutes is written to
MongoDB, its history is saved and it is taken out of Redis. Tried on 25 December
2026 on a throwaway copy, build `da59481a0e`, with the copy's own Redis:

| | Off (as now) | On |
| --- | --- | --- |
| Text typed in 3 projects, everybody has left | after 8 minutes only in Redis | in MongoDB within about 4 minutes, no longer in Redis |
| The project is opened again and nobody types | not tried | taken out of Redis; typing afterwards is saved |
| Two people type 372 lines in one file while it is written 40 times in a row; and 7 projects in which somebody starts to type about when it is written | not tried | every line once and in order, in the editor, on the server and after a reload |
| App crashes with 3 projects waiting, starts again | not tried | 2 written within 90 seconds; 1 failed because the web service did not answer yet, and was forgotten |

The last case lost no text, but that project would have stayed in Redis until
somebody opened it again. A project whose write fails now goes back into the
queue and is tried again three minutes later (`DeleteQueueManager.js`). With
that change, and the web service stopped while 3 projects were due: all 3 were
queued again and were in MongoDB four minutes after it came back.

## The drill again, 25 December 2026

Build `56823a6420` (release 21, the one that was live), on two throwaway copies
on the Institute server, with the present `server.env`: text is written to
MongoDB in the background and a failed write is tried again. The same harness,
two people, one long compile across each run.

| Run | Redis away | Lines typed while Redis was away | Acknowledged text, before and after | Requests during the outage | Services restarted |
| --- | --- | --- | --- | --- | --- |
| `restart` | 0.3 s | Saved 1.5 s after the last one | the same for both | none failed | None |
| `kill` | 0.3 s | Saved 2.2 s after the last one | the same for both | none failed | None |
| `docker-restart` | 0.9 s | Saved 2.2 s after the last one | the same for both | none failed, slowest 0.5 s | None |
| `outage 10` | 10.6 s | Saved 4.2 s after Redis was back | the same; new lines were already arriving for user 1 | none failed, slowest 10.5 s | None |
| `outage 30` | 30.4 s | Saved | the same for both | 21 of 60 polls failed, a page load HTTP 500 | document-updater, real-time |
| `outage 60` | 60.6 s | **Not saved**: Out of sync, all three lines in the dialog's local copy | the same for both | 86 of 120 polls failed, a page load HTTP 500 | document-updater, real-time |

- In every run the editor, a reload, the ZIP and MongoDB had the same text at
  the end, with no line missing or doubled apart from the three unsaved lines
  of `outage 60`.
- Both people stayed signed in every time, and no request failed any more once
  Redis had been back for five seconds.
- So up to about 30 seconds nothing is lost, as on 7 December. A restart of
  Redis takes about one second and nobody notices it.

## The live service, 25 December 2026

The live Redis was restarted once at 22:20 IST, while nobody had a project
open. `docker restart` took 1.7 s and Redis answered after 3.5 s. All 973
sessions were kept. There were no unsaved documents and no waiting history
before or after. No service of the app restarted.

Of 165 checks in 45 s (three each: document updater, real-time, sign-in page),
one failed once, for the document updater, and it wrote one error to its log.
The sign-in page answered throughout, at most in 0.04 s.

Not covered: somebody typing on the live service at that moment. That is what
the copies show.

## Reproducing

The scripts, Compose file and steps are in
[`redis-restart-159/`](redis-restart-159/README.md). Each run takes four to six
minutes and writes its hashes, timings, queue polls, editor states and
screenshots to its output directory.
