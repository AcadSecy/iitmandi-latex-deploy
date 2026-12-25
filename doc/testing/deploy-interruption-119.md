# Editing and compiles during a deployment (#119)

Every deployment replaces the app container (`docker compose up -d` in
`deploy/server/deploy.py`), so every signed-in user is interrupted. This drill
deploys a new image the way `deploy.py` does while one user is typing and
compiling and a second user holds an unsaved edit, and records what each user
sees, how long it lasts, what is saved and how compiles recover.

**Result:** no text was lost. Everything the editors showed as typed,
including text typed during the shutdown and an edit held offline from before
the deployment, was in the ZIP exactly once afterwards and in MongoDB. The
interruption is real and visible: the site is closed about 4 to 9 seconds after
the stop signal, open editors are sent to the Maintenance page after 13 to 16
seconds, and pages fail (502) from about 21 seconds until the new container
answers. On the live service's own records that was about 40 seconds on a
quiet server (26 November), but 3 minutes 13 seconds for the timer's
deployment at 15:46 IST on 7 December, while the server was busy with test
stacks; on the drill stack, sharing the server with that test work, 46 to 79
seconds with users connected and up to 143 seconds under heavy load. A
compile running at the stop is lost and has to be started again, and compiles
can fail with **Server Error** for up to 29 seconds after pages work again.
Neither the Maintenance page nor the proxy's error page reloads by itself.
Deployments therefore need a window; a proposal is at the end.

## Environment

- 7 December 2026, disposable Compose stack `wf-d119` on the Institute server
  (only `127.0.0.1:18119` published), never the live containers.
- Images: `ghcr.io/acadsecy/iitmandi-latex-server:068f05a8fc` (image ID
  `78ad6ecf5e64`), `:013c3b7d01` (`c1085c823661`, the image the live service
  runs) and `:1f97355ed6` (`845e0e7f7a7b`, the next staging image published).
  MongoDB `mongo:8.0` as a replica set, Redis `redis:7.4-alpine` with the live
  persistence settings, the repository's `server.env` with the values from
  `operations/capacity.override.yml`.
- The container is replaced by `drill-deploy.py`, which loads
  `deploy/server/deploy.py` from staging (`771cc87fb1` for run 4 and quiet 4,
  `013c3b7d01` before) and uses its own `.env` writing, `compose config
  --quiet` and `compose up -d --remove-orphans`. Pulls, label checks, the
  source checkout and the compile-image retag happen in `deploy.py` before the
  old container is stopped, so they do not add to the interruption and were
  skipped.
- Differences from live: local sign-in instead of LDAP, compiles in a private
  Docker daemon (dind) instead of the host's, 6 CPUs for the app instead of 8,
  and an nginx front proxy on loopback standing in for the Institute proxy.
  The server was shared with other test stacks (load average 10 to 17 on 48
  CPUs), which made Docker and the container start slower than on the live
  service (see "Live service records").
- Browsers: headless Chromium (Playwright 1.52), two generated test accounts.
  How to run it again: [deploy-interruption-119/README.md](deploy-interruption-119/README.md).

## What one run does

1. User A creates a project and shares it with user B. Its `main.tex` pauses
   50 seconds in TeX while it contains `DRILL-COMPILE` and not `RECOVERED`.
2. A types `A-ACKED-1 DRILL-COMPILE` and B types `B-ACKED-1`; each must appear
   in the other browser, so the server has acknowledged both.
3. B goes offline (browser offline, WebSocket closed) and types `B-UNSAVED-1`.
4. A starts a compile and the deployment begins. A keeps the compile running
   until Docker sends SIGTERM to the old container (time 0 below).
5. A types a token (`t001`, `t002`, ...) every 0.3 seconds and reloads every
   5 seconds whenever the page is not the editor. B comes back online about 3
   seconds into the outage.
6. After recovery A types `RECOVERED`; A and B press Recompile until a PDF
   arrives. The ZIP, MongoDB, both editors and the PDF are compared with what
   was typed.

Runs 1 and 2 used earlier versions of the browser driver: run 1 did not
recompile until a PDF arrived, and in run 2 Compose took 62 seconds to stop
the old container, so A's compile and typing had finished before the stop.
Run 3 used the committed driver with the container name written into it.
Run 4 and quiet 4 used the committed scripts unchanged, on a stack set up from
scratch with the README steps.

## Timeline

Seconds from Docker's SIGTERM to the old container. "Maintenance" is the
first `/login` answer with the Maintenance page (HTTP 503), "502" the first
failed `/status`, "up" the first `/status` 200 from the new container,
"compiles" the first answer from the compile service inside it, "ready" when
the `deploy.py` readiness check (5-second polling) returned.

| Run | Image change | Users | Maintenance | 502 | Old container exited | New started | Up | Compiles | Ready |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | 068f05a8 → 013c3b7d | 2 | 6.3 | 21.7 | 29.0 | 30.6 | 76.9 | not measured | 81.0 |
| 2 | 068f05a8 → 013c3b7d | 2 | 4.7 | 20.7 | 26.4 | 31.4 | 69.3 | 87.6 | 71.7 |
| 3 | 068f05a8 → 013c3b7d | 2 | 3.6 | 20.6 | 23.3 | 25.3 | 45.8 | 46.0 | 50.5 |
| 4 | 013c3b7d → 1f97355e | 2 | 5.5 | 22.3 | 28.8 | 40.6 | 78.8 | 105.0 | 80.9 |
| quiet 1 | 013c3b7d → 068f05a8 | 0 | 9.0 | 25.3 | 46.2 | 53.5 | 124.1 | 130.5 | 124.0 |
| quiet 2 | 013c3b7d → 068f05a8 | 0 | 4.0 | 21.6 | 112.5 | 116.6 | 142.6 | 147.3 | 146.8 |
| quiet 3 | 013c3b7d → 068f05a8 | 0 | 4.2 | 20.7 | 25.3 | 29.5 | 90.0 | 119.4 | 94.9 |
| quiet 4 | 1f97355e → 013c3b7d | 0 | 4.1 | 22.5 | 26.5 | 31.2 | 67.0 | 91.1 | 71.5 |

The shutdown half is steady because it is scripted in the image's three
pre-shutdown scripts. The first ("close site") writes "closed" to the site
status file (web reads it every 5 seconds), waits 5 seconds, disconnects every
editor with a 5-second notice, waits up to 10 seconds for editors to reload,
and stops real-time. The second writes every document the document updater
holds in Redis to MongoDB ("flush document updater"); the third flushes
project history. Then runit stops.
From SIGTERM to "Killing all processes" took 22.7 to 27.5 seconds in every
run. The rest varied with the server's load: Docker reported the old container
stopped 0.6 to 19 seconds later (89 seconds in quiet 2), the new container's
first log line came 3 to 37 seconds after its start (1.2 seconds on the live
service), and runit booted 12 to 61 seconds after the start (8.6 seconds on
the live service). Before the stop, Compose spent 1.3 to 62.6 seconds
between printing "Recreate" and stopping the old container; the old
container kept serving during that time, so it is not part of the
interruption.

Run 4 in detail (`python3 timeline.py out/run4`):

```
  -18.4  A presses Recompile (50 s compile); the deployer starts
   -0.0  SIGTERM to the old container; the close-site script starts
    0.7  A types t001 (then one token every 0.3 s)
    5.5  new page loads get the Maintenance page (HTTP 503)
    7.1  A's compile status request: HTTP 503; the compile result never arrives
   10.3  A sees "Please wait ... The editor will refresh automatically" and Disconnected
   11.4  B (offline since -20.8 s) is read-only: "Connection lost with unsaved changes"
   14.1  A's last accepted token (t039); at 15.4 the editor has reloaded into the Maintenance page
   19.4  document updater flush starts; 21.3 MongoDB has all 39 tokens
   22.3  /status and /login: 502 Bad Gateway
   28.8  old container exited (its compile container in the private daemon ran on to 34.5)
   29.2  B comes back online (the app is still down)
   40.6  new container started (1f97355e)
   78.8  /status 200, /login 200
   79.0  B's banner offers Try now; one click and B is editable (80.0)
   80.9  deploy.py readiness check returns
   85.5  A's reload opens the editor; MongoDB has B-UNSAVED-1; A's automatic compile: HTTP 500, Server Error
  102.2  A presses Recompile: HTTP 500 again
  105.0  the compile service answers
  166.8  A's next Recompile (pressed at 113.1): PDF
  190.8  B's Recompile: PDF
```

## What each user sees

**A, typing and compiling.** For the first 4 to 9 seconds nothing changes.
Then new page loads get the Maintenance page while the open editor still
saves. At about 10 seconds the editor shows **Please wait**, "We're performing
maintenance on IIT Mandi LaTeX ... The editor will refresh automatically in 3
seconds", and **Disconnected**:

![Please wait and Disconnected in the editor](deploy-interruption-119/a-maintenance-banner.png)

Typing was accepted until 12 to 14 seconds. At 13 to 16 seconds the editor
reloads itself into the Maintenance page, which gives the admin email from
`server.env` as the contact:

![Maintenance page](deploy-interruption-119/a-maintenance-page.png)

From about 21 seconds every request fails with the front proxy's 502 page. On
the live service the Institute proxy answers instead; its page was not tested.

![502 from the front proxy](deploy-interruption-119/a-proxy-502.png)

Neither page refreshes itself (`closed.pug` has no refresh); the user has to
reload. After a reload once the new container answers, the editor opens with
all text, including B's offline edit, and starts a compile by itself. While
the compile service is still starting, that compile fails:

![Server Error after recovery](deploy-interruption-119/a-compile-server-error.png)

**B, offline with an unsaved edit.** B saw "Connection lost with unsaved
changes. Don't reload or close this tab. Your changes will save when we get
the connection back.", "Saving main.tex... (N seconds of unsaved changes)" and
"Lost Connection, Reconnecting in N secs, Try Now"; about 30 seconds after
going offline the editor became read-only:

![B offline with an unsaved edit](deploy-interruption-119/b-offline-unsaved.png)

Coming back online during the outage changed nothing visible. In run 3 B
reconnected by itself 0.9 seconds after the new container answered. In runs
1, 2 and 4 the driver pressed **Try Now** as soon as the new container
answered (so whether B would have reconnected on its own timer was not
measured there) and B was editable within 1.1 seconds. In every run
`B-UNSAVED-1` then reached the server and A's editor once:

![B after reconnecting](deploy-interruption-119/b-reconnected.png)

## Source checks

Final ZIP `main.tex` against what the editors showed:

| Run | Markers in the ZIP | Tokens A's editor accepted | In the ZIP | Missing / extra | Editors (non-empty lines) equal the ZIP |
| --- | --- | --- | --- | --- | --- |
| 1 | A-ACKED-1, B-ACKED-1, B-UNSAVED-1 once each | 44 (from -2.0 to 13.1 s) | 44 | none / none | A yes, B yes |
| 2 | once each | 114 (all before the stop) | 114 | none / none | A yes, B yes |
| 3 | once each | 34 (0.7 to 12.3 s) | 34 | none / none | A yes, B yes |
| 4 | once each, `RECOVERED` once | 39 (0.7 to 14.1 s) | 39 | none / none | A yes, B yes |

- MongoDB's copy, read once a second, had every accepted token by 19.5 s (run
  3) and 21.3 s (run 4), right after the document updater flush and before the
  old container stopped; in run 2 the tokens typed before the stop were also
  written by that flush (19.6 s). `B-UNSAVED-1` reached MongoDB at 72.7, 50.6
  and 85.5 s in runs 2 to 4, after B reconnected.
- Run 4 at the end: MongoDB's lines equal the ZIP's `main.tex` (the ZIP adds a
  trailing newline); each marker once in both.
- The browser's text of the editors has an extra newline for each empty line,
  so editors were compared line by line without empty lines.

## Compile recovery

- **The compile running at the stop is lost.** Its status request got HTTP
  503 once the site was closed (5.7 s in run 3, 7.1 s in run 4, 10.1 s in run
  1). The compile container is a sibling container, so it was not stopped: it
  ran to its end (43.1 s in run 3, 34.5 s in run 4) and nobody received the
  result. After a reload the editor starts a new compile by itself.
- **The first compiles after recovery can fail.** Web answers before the
  compile service: 0.2 s earlier in run 3, 18.3 s in run 2, 26.2 s in run 4,
  and 6.4, 4.7, 29.4 and 24.1 s in quiet 1 to 4. A compile in that gap fails with HTTP 500 and "Server Error:
  Sorry, something went wrong and your project could not be compiled" (runs 1,
  2 and 4). `deploy.py` declares the deployment live on web's `/status` alone.
- **The next Recompile works.** Run 3: the automatic compile after the reload
  succeeded, then A and B compiled at the first try. Run 4: A's second
  Recompile produced the PDF after 54 s (the first full compile in the new
  container, after "files out of sync, please retry"); B's took 23 s. Run 2:
  A's first Recompile ended "timedout" at the 120 s limit (that driver version
  left the 50 s pause in the document, and the compile ran 148 s), the second
  succeeded, then B's.
- The PDFs from those compiles (runs 2, 3, 4) contain `A-ACKED-1` and
  `B-UNSAVED-1`. Run 1's driver stopped after two 500 responses, so its last
  PDF was the one from before the deployment.

## Live service records

Read only, from the Institute server:

- The deployment of `013c3b7d01` on 26 November (journal of
  `iitmandi-latex-deploy.service`): Compose printed "Recreate" at 04:25:18
  UTC, "Recreated" at 04:25:41, "Started" at 04:25:42, and `deploy.py`
  printed `live:` at 04:25:57. So the old container was gone within 23
  seconds and `/status` answered within 15 seconds of the start: about 40
  seconds from stop to service.
- The container now running was created on 2 December at 05:55:25 UTC and
  started at 05:55:46.8 (old container stopped in about 22 seconds); its first
  log line came 1.2 seconds after the start and runit booted 8.6 seconds after
  the start.
- The deployment of `df164f6` by the timer on 7 December, while this drill
  was being written up: "Recreate" at 10:16:55 UTC (15:46 IST), "Recreated"
  at 10:18:37, "Started" at 10:18:43, `live:` at 10:20:08, so 3 minutes 13
  seconds in all. The new container's first log line came 31 seconds after its
  start and runit booted 76 seconds after it. The server was loaded by test
  stacks at the time (load average 15 to 17), so the live service slows down
  the same way as the drill stack when the server is busy.
- The deployment timer runs `deploy.py` a minute after each check finishes and
  installs any new staging image as soon as it is published, at any hour: the
  deployment above began in the middle of a working afternoon, 17 minutes
  after its pull request (#208) was merged at 09:59 UTC.
- The live admin email setting is a `.test` address, so the Maintenance
  page currently gives users an address that does not receive mail.
- Activity by hour, last 60 days (aggregate counts only, pre-launch testing
  traffic: 70 sign-ins): sign-ins, project updates and history writes all fell
  between 01:00 and 04:59 and between 10:00 and 23:59 IST, with none at all
  from 05:00 to 09:59 IST.

## Proposed launch deploy window

An interruption is certain: about 40 seconds on a quiet server, over 3
minutes on a busy one, and possibly 30 seconds more before compiles work. Text
is safe, but compiles in progress are lost and users must reload by hand.
Proposal:

- **Deploy on weekdays between 07:00 and 09:00 IST**, when the recorded
  activity was zero and an operator can watch the deployment and roll back
  within the morning. Not in the week of a known submission deadline or exam,
  and not while builds or test stacks are running on the same server.
- **Outside the window, only urgent fixes** (security, data loss, sign-in),
  installed by a maintainer with `deploy.py --commit` and announced first.
- **Enforce it in the timer** rather than by merge timing. For example, in
  `iitmandi-latex-deploy.timer` replace `OnUnitInactiveSec=60` with
  `OnCalendar=Mon..Fri *-*-* 07,08:*:00 Asia/Kolkata` (systemd 257 on the
  server accepts the time zone; `systemd-analyze calendar` gives every minute
  from 01:30 to 03:29 UTC). Merges outside the window then wait for the next
  morning. This changes the release flow, so it needs the release
  owner's decision and a reinstall of the timer on the server.
  Since then `deploy.py --hours 03:00-06:00` does this without a change to the
  timer, for every day of the week.
- **Decided on 25 December 2026** by the owner: no fixed hours. An update is
  installed at once, at any hour, while fewer than 3 people have a project open,
  and otherwise waits until that is so (`deploy.py --fewer-than 3`).
- **Before launch**, set the admin email in `server.env` to the support
  address that the Maintenance page should show.
- **Re-check the window** after the first launch week with the same hourly
  counts; testing traffic is not the launch audience.

## Not covered

- The Institute proxy's page during the 502 phase, and HTTPS, were not
  exercised; the drill's front proxy was plain nginx on loopback.
- LDAP sign-in, and compiles on the host's own Docker daemon (the drill used
  a private daemon) were not exercised.
- How long an offline edit survives without reconnecting was not measured
  beyond the 100 seconds of run 4.
- Only two users. Disconnecting and reconnecting many editors at once, and
  the compile queue under load right after a deployment, were not measured.
- The start-up times on the drill stack are slower than on the live service
  because of the shared server; the live figures above come from its own
  records, not from a drill run on it.
