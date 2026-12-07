# Stale and unavailable capacity readings (#137)

Admins must be able to tell a current capacity reading from an old one on
**Admin Panel → Capacity and usage** (`/admin/capacity`, built in #52). Before
this change the page showed one line per source ("Stale: last successful
reading. Measured …") above the old figures, laid out exactly like current
ones, and a page left open kept calling its readings fresh indefinitely.

## What the page shows

Each source (editor places, compile queue, storage) has:

- a **Fresh**, **Stale** or **Unavailable** badge and its **reading age**
  ("Reading age 2 minutes 5 seconds (measured 7 Dec 2026, 13:30:00 IST)");
- when stale, a warning that names the reason (the latest refresh failed, did
  not finish within 1.5 seconds, or no refresh has succeeded for more than
  30 seconds) and says the figures are the last successful reading, not
  current values. The figures column is headed **Count (stale)** or
  **Amount (stale)**, and the table caption says the same for screen readers;
- when unavailable, an error notice and no figures.

A summary at the top lists every source that is not current. The JSON at
`/admin/capacity/data` carries the same `state`, `reason` (`failed`,
`timeout`, `expired` or `null`) and `ageSeconds` per source, and
`staleAfterSeconds` and `timeoutSeconds` for the snapshot. Reasons are fixed
words; source errors are logged in web's log as `capacity reading was not
refreshed`, never sent to the browser.

The page still does not poll the server. A small page script ages the
readings every second; once a reading that was fresh on load passes the
30-second limit, its badge and figures heading turn stale and a notice asks
the admin to select **Refresh readings**.

## Operator response

See [Server operations](../../deploy/server/operations/README.md): a stale or
unavailable source means its figures must not be used for capacity decisions
until a refresh shows it fresh again. Editor places read Redis, the compile
queue is the web process itself, and storage reads the data mount. A stopped
editor-places Redis also stops editor admission for normal accounts, so it is
the first thing to check when that source goes stale.

## Verification on 7 December 2026

**Build.** Image `wf-i137/iitmandi-latex-server:fe53f61465` (image ID
`sha256:b9cebe1e215c…`), built on the Institute host from commit
`fe53f61465` with `server-ce/Dockerfile` and the same compile base as the
current staging image
(`iitmandi-latex-server-base@sha256:187c816413c0…`). The commits after it
change only this document, the operations README and the screenshots.

**Environment.** A disposable Docker Compose stack on the Institute host
(project `wf-i137`, port bound to 127.0.0.1): the image above with its own
MongoDB 8.0 and Redis 7.4, `server.env` from `deploy/server`, local accounts
instead of LDAP, and 4 compile slots, 15/25 editor places and a 10% disk
reserve. The editor-places reading was given a Redis of its own
(`settings.redis.editorPlaces`) so that this one feed could be stopped while
sessions kept working; the live service uses its main Redis for both. One
site-admin and six normal test accounts were created in this stack only. The
live service, its containers and the deploy timer were not touched.

**Tests** (in `node:24` on the Institute host):

- `vitest --project=Parallel modules/admin-tools/test/unit/src` plus the
  compile telemetry, queue and manager tests: 5 files, 88 tests passed.
- `mocha modules/admin-tools/test/frontend/capacity-freshness.test.ts`:
  6 passing.
- `tsc --noEmit`: no type errors in the changed files (240 in other files).

Under heavy load from other work on the host (load average 20–39), two
reruns each had one unchanged test (the admin view precompile and a compile
telemetry test) exceed vitest's 5-second timeout; with `--testTimeout=30000`
all 88 passed in 5.8 seconds.

**Stopping one feed** (headless Chromium, 1440 × 1100 and 390 × 844):

| Step (IST)                                    | Editor places                                    | Compile queue, storage |
| --------------------------------------------- | ------------------------------------------------ | ---------------------- |
| 08:26:20, all feeds running                   | Fresh, age 1 second                              | Fresh                  |
| 08:26:21, editor-places Redis stopped         |                                                  |                        |
| 08:26:59                                      | Stale (`timeout`), age 40 seconds, `Count (stale)` | Fresh, age 0 seconds   |
| 08:27:05, phone width                         | Stale (`timeout`), age 46 seconds                | Fresh                  |
| 08:27:06, JSON                                | Stale (`failed`), age 48 seconds                 | Fresh                  |
| 08:28:09, app restarted with Redis still down | Unavailable (`timeout`), no figures              | Fresh                  |
| 08:28:13, Redis started again                 |                                                  |                        |
| 08:31:19                                      | Fresh, age 1 second                              | Fresh                  |

The web log recorded `capacity reading was not refreshed` with `source:
editors` and reason `timeout`, then `failed` once the Redis client gave up
(`MaxRetriesPerRequestError`). No page errors and no horizontal overflow at
either width. Left open, a page loaded with fresh 9-second-old readings
showed all three as **Stale**, 31 seconds old, with the "Readings not
refreshed" notice after 22 seconds.

**Compared with real activity.** Six test accounts each uploaded a project
whose compile takes about 26 seconds and compiled it at the same time (4
slots). Every dashboard reading taken during the run matched the queue state
each account saw for its own compile, and the `pdflatex` processes in the
container:

| Reading measured (UTC) | Dashboard active / queued / paused | Accounts running / waiting / paused | `pdflatex` processes |
| ---------------------- | ---------------------------------- | ----------------------------------- | -------------------- |
| 02:52:47               | 4 / 2 / 0                          | 4 / 2 / 0                           | 4                    |
| 02:53:02               | 4 / 2 / 0                          | 4 / 2 / 0                           | 4                    |
| 02:53:17               | 2 / 0 / 0                          | 2 / 0 / 0                           | 2                    |
| 02:53:33               | 2 / 0 / 0                          | 2 / 0 / 0                           | 2                    |

All six returned `success` (four after 26–28 seconds, two after 52 seconds),
and the successful total for the window rose by exactly 6. The storage
reading equalled `statfs` of the data mount to the byte before and after a
1 GiB write (used and available both moved by 1.17 GiB; the ZFS pool is
shared with other work on the host).

## Screenshots

Editor places stale after its Redis was stopped:
![Stale editor places](evidence/issue137-stale.png)

Editor places unavailable after a web restart with its Redis still stopped:
![Unavailable editor places](evidence/issue137-unavailable.png)

A page left open past the 30-second limit:
![Readings aged on an open page](evidence/issue137-expired.png)

Phone width, stale:
![Stale editor places on a phone](evidence/issue137-stale-mobile.png)
