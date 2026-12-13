# Reboot recovery check (#157)

[`reboot-check.py`](reboot-check.py) records what a host reboot does to the server profile: the order in which the containers come back, how long until the app answers, whether data and sessions survived, and whether a compile works.

It only reads. It never starts, stops or restarts anything. It prints counts, hashes, times and states, never document text, settings values or credentials.

## On the host

As the deploy user or root, with Docker:

```sh
python3 reboot-check.py before --out /tmp/reboot-157
# reboot the host, log in again, then within ten minutes:
python3 reboot-check.py after --out /tmp/reboot-157 --compile
```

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

The real check of #157 still needs a reboot of the replacement host.
