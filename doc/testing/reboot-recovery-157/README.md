# Reboot recovery check (#157)

[`reboot-check.py`](reboot-check.py) records what a host reboot does to the server profile: the order in which the containers come back, how long until the app answers, whether data and sessions survived, and whether a compile works.

It only reads (except `--compile`, which compiles and deletes a made-up project). It never starts, stops or restarts anything. It prints counts, hashes, times and states, never document text, settings values or credentials. When hashing a project with `--project`, it reads Redis `doclines:<id>` directly and falls back to MongoDB without loading the document into Redis, so the Redis key count is not changed.

## On the host

As the deploy user or root, with Docker:

```sh
python3 reboot-check.py before --out /var/tmp/reboot-157
# reboot the host, log in again, then within ten minutes:
python3 reboot-check.py after --out /var/tmp/reboot-157 --compile
```

Use `/var/tmp`, not `/tmp`: `/tmp` can be emptied at boot, which deletes `before.json`.

- `after` waits up to `--wait` seconds (default 900) for `/status` to answer 200 and MongoDB to be healthy.
- It then writes `after.json` and `reboot-check.md`. The report has the boot sequence from systemd, `docker events` and the containers' own logs, the before and after readings side by side, and the time of the first compile.
- Run `after` within ten minutes: Docker keeps only its most recent events, and MongoDB's health checks push the start events out in about a quarter of an hour.
- With `--project <id>` of a synthetic project, it also compares the SHA-256 of each of its documents before and after.

The defaults match `deploy/server`. For a disposable stack, set `--compose-project`, `--app`, `--mongo`, `--redis` and `--status-url`.

## Dry run, 12 December 2026

The script was tried on a disposable stack in a cloud container. That was **not a reboot**: the three containers were restarted with `docker restart`.

- **Readings:** `before` and `after` gave the same counts: 1 user, 17 projects and 68 documents in MongoDB, 571 keys and 47 sessions in Redis.
- **Timeline:** `after` listed Redis and MongoDB ready about 1 s after the restart, and real-time and the document updater listening 18 s after it.
- **Compile:** the compile of a made-up project succeeded in 0.6 s.
- **Reboot detection:** the report said that the boot id was unchanged, so the host had not rebooted.
- **App not answering:** the test stack's web service did not start after the restart, because a settings file mounted from a newer branch named a module that its image does not have. The report said "`/status` 200 first seen by `after`: not within the wait" and went on with the other readings, so it also reports a host where the app does not come back.

## Virtual machine reboot check

Run inside `.github/workflows/host-drill.yml` through `doc/testing/restore-drill/vm/reboot.sh` on the restored Ubuntu 24.04 replacement machine, using `/var/tmp/reboot-157`. Fill the table below from the passing run:

| Item | Passing run |
| --- | --- |
| Workflow run and date (UTC) | [25 December 2026](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/51813665223) |
| Host (Ubuntu, kernel, CPUs, memory) | Ubuntu 24.04.5, kernel 6.8.0-155, 4 CPUs, 9.7 GiB |
| Boot id changed (before / after) | yes (`482e377d` / `5f4fabf3`) |
| `/var/tmp` kept; `/tmp` kept or emptied | kept; `/tmp` was emptied |
| `systemctl reboot` to `/status` stopped answering | 60.8 s |
| `systemctl reboot` to SSH with new boot id | 81.2 s |
| `systemctl reboot` to `/status` 200 again | 97.3 s (26.9 s after the new system started) |
| MongoDB counts (before / after) | 4 users, 8 projects, 12 docs / the same |
| Redis keys and sessions (before / after) | 96 keys, 9 sessions / 82 keys, 9 sessions, see below |
| Synthetic project document hashes (before / after) | 3 documents, the same |
| First compile (`status`, seconds, time since boot) | success, 1.0 s, 26.9 s |
| Differences reported by `reboot-check.py` | only the number of Redis keys |
| Browser checks after reboot | all passed |
| Cron (`monitor.py`) and `iitmandi-latex-deploy.timer` after reboot | both ran again |

The Redis counts differ because the script of that day counted the keys first and then loaded the project's documents into Redis to hash them. It now reads them without loading them. A real reboot of the Institute server itself is not covered by the virtual-machine drill.
