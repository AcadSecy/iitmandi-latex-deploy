# Load test tool check (#22)

This checks the load test in `tools/load-test/` against a running app before it
is pointed at the Institute server. **The numbers here are not the server's.**
The report #22 asks for comes from the runs on the Institute server (10 to 15
users, announced first) and on a launch-sized server (50 users).

## Where it ran, 10 December 2026

- The upstream Community Edition image (`sharelatex/sharelatex@sha256:8fe42ff1991cb0cd5a3750171d2c568f78cd8c75f60eba1279e5ddf6fd427271`,
  built 18 November 2026) with MongoDB 8.0 (a one-member replica set) and
  Redis 7. Everything ran in Docker on one 4-CPU, 15 GiB machine; the load test
  ran on the same machine.
- That image has no editor waiting room and no compile queue (they are ours),
  so those two paths were not reached here. They are covered by the tool's
  tests against a stand-in server (below), and get their first real run on the
  Institute server.
- 12 local accounts made with `create-accounts.mjs` (12 passwords at 5 a
  minute: the app's limit is 6 a minute per address).

## Run 1: 12 users

`--users 12 --ramp 30 --duration 90 --edit-every 1000 --compile-every 30`:
each typed 6 characters a second and compiled about every 30 seconds, twice as
often as the defaults.

| Step | n | median | p90 | p95 | max |
| --- | --- | --- | --- | --- | --- |
| login | 12 | 279 ms | 296 ms | 333 ms | 333 ms |
| editor page | 12 | 17 ms | 25 ms | 183 ms | 183 ms |
| connect and join project | 12 | 19 ms | 21 ms | 90 ms | 90 ms |
| open file | 12 | 20 ms | 27 ms | 58 ms | 58 ms |
| edit accepted | 1260 | 2 ms | 2 ms | 3 ms | 9 ms |
| edit applied | 1260 | 4 ms | 5 ms | 5 ms | 17 ms |
| compile | 43 | 221 ms | 329 ms | 341 ms | 354 ms |
| compile, server side | 43 | 196 ms | 281 ms | 287 ms | 295 ms |
| PDF download | 43 | 2 ms | 2 ms | 2 ms | 15 ms |

All 43 compiles succeeded and all 12 projects were made on the first run. No
errors.

## Run 2: the app restarted in the middle

`--users 12 --ramp 20 --duration 130`, the same pace, with `docker restart` of
the app container 50 seconds in. The app was down for about 30 seconds.

| Seconds | Editing | Edits applied | Errors |
| --- | --- | --- | --- |
| 40 to 50 | 12 | 117 | 0 |
| 50 to 60 | 0 | 61 | 18 |
| 60 to 70 | 0 | 0 | 13 |
| 70 to 80 | 6 | 40 | 0 |
| 80 to 90 | 9 | 69 | 0 |
| 90 to 100 | 12 | 111 | 0 |

The 31 errors were 12 lost connections, 18 failed attempts to load the editor
page while the app was down ("fetch failed", then 502 from its proxy), and one
compile answered 503 ("down for maintenance"). Every user came back to typing
on their own (median 19.2 s after the drop, at most 40.9 s; 30 reconnect
attempts in all), and the run then finished without errors: 1352 edits, 43 of
44 compiles successful.

The first version of the tool stopped a user for good after a lost connection;
the editor reconnects, so the tool now does too.

## Tests

`node --test 'tools/load-test/test/*.test.mjs'`: 11 passed. They cover the
socket.io packets, cookies and the CSRF token, the accounts file, the login
pace and the report, and, against a stand-in server, a user sent to the
waiting room at position 3 who asks for a place until admitted, and one still
waiting when the run ends. CI runs them when `tools/load-test/` changes.

## Next

1. Make 15 accounts on the Institute server and run 10 to 15 users from a
   machine on the campus network, announced in the group, with
   `sample-host.sh` recording the containers on the server. With
   `EDITOR_SESSION_LIMIT=15` and `EDITOR_SESSION_MAX=25`, 15 users all get in.
   To see the waiting room in the same window, lower both to 5 for that run,
   then put them back.
2. Record the report here with the CPU and memory graphs.
3. Run 50 on a launch-sized server and set the limits (#117).
