# Health monitor alert and recovery drill (#161)

On 12 December 2026, 07:54 to 07:59 UTC, `deploy/server/operations/monitor.py` was run through repeated failures of a dependency, a recovery, a short blip, a stopped container and a test alert. Every alert, reminder and recovery notice arrived as `deploy/server/operations/README.md` describes.

This repeats the 10 December drill (comment on #161) with the monitor now on `staging` (`b65d514`, in the running build `f9143f0`). That drill found that a **paused** container was never reported. **It is now reported**, and its alert, reminder and recovery all arrived.

**Files**
- Script: [`fixtures/monitor-alerts-161.py`](fixtures/monitor-alerts-161.py).
- Every check and action: [`evidence/monitor-alerts-161-12dec-drill.jsonl`](evidence/monitor-alerts-161-12dec-drill.jsonl).
- Every webhook received, with its arrival time and full text: [`evidence/monitor-alerts-161-12dec-received.jsonl`](evidence/monitor-alerts-161-12dec-received.jsonl). The work directory's path is replaced by `<workdir>`.

## Environment

- **Host:** a cloud container with Docker, not the Institute host.
- **App:** a disposable stack on `ghcr.io/acadsecy/iitmandi-latex-server:aa8c2a555a830a1d9c8b56a28309f8246bd816c3`. It was only asked for `/status` and inspected; it was never stopped or paused.
- **Dependency that fails:** a throwaway `redis:7.4-alpine` container with no network, `tracke-161-redis`, watched with `MONITOR_CONTAINERS=<app>,tracke-161-redis`. The script starts and removes it.
- **Monitor:** `monitor.py` from this branch, the same as on `staging`.
- **Alert settings:** `ALERT_ENVIRONMENT=disposable drill`, a JSON webhook to a receiver on 127.0.0.1, `ALERT_REPEAT_HOURS=0.02` (72 s, so a reminder fits in the drill; the default is 12 h). `ALERT_AFTER_CHECKS` and `CLEAR_AFTER_CHECKS` were left at their default of 2.
- **Check interval:** 10 s instead of the timer's 5 min. The counts are the same; only the times shrink.

## Timeline

| UTC | What happened | Monitor | Webhook received |
| --- | --- | --- | --- |
| 07:54:59, 07:55:09 | Baseline | healthy | – |
| 07:55:09 | `docker pause` | | |
| 07:55:19 | 1st failing check | "not healthy (paused)" | – (one failure is not enough) |
| 07:55:29 | 2nd failing check | same | **ALERT** at 07:55:29 |
| 07:55:40 | 3rd failing check | same | – (no repeat) |
| 07:57:00 | Failing past the repeat interval | same | **STILL FAILING** at 07:57:00, "4 failing checks" |
| 07:57:00 | `docker unpause` | | |
| 07:57:10 | 1st passing check | healthy | – |
| 07:57:20 | 2nd passing check | healthy | **RECOVERED** at 07:57:20, "failing for 1 min, 07:55 to 07:57 UTC, 4 failing checks" |
| 07:57:30 | Short blip: pause, one failing check, unpause | "not healthy (paused)" | – |
| 07:57:40, 07:57:50 | Two passing checks | "Cleared before alerting" | – (no alert for a blip) |
| 07:57:50 | `docker stop` | | |
| 07:58:00, 07:58:11 | Two failing checks | "not healthy (exited)" | **ALERT** at 07:58:11 |
| 07:58:11 | `docker start` | | |
| 07:58:21, 07:58:31 | Two passing checks | healthy | **RECOVERED** at 07:58:31 |
| 07:58:41 | `monitor.py --test-alert` | | **TEST** at 07:58:41 |

Each notice names the environment, the problem and since when (UTC and IST), then a reading: the app's HTTP status, every watched container's state, disk, memory, the last successful backup and the running image. The app answered 200 throughout.

## What this shows

- **Alert after two failing checks**, not one. On the host's 5-minute timer, a failure is reported within 5 to 10 minutes.
- **No repeats** while the same problem lasts, then **one reminder** after `ALERT_REPEAT_HOURS`.
- **A recovery notice** after two passing checks, with how long the problem lasted.
- **No alert for a blip** that clears before the second failing check.
- **Paused and stopped containers** are both reported. The 10 December gap is closed.

## Not covered

- **A real destination.** The webhook went to a local receiver. Delivery to the Institute's mail or chat needs the destination and responder of #23 (step 10 in the host steps on #94).
- **The host's systemd timer** and `journalctl -t iitmandi-latex-monitor`: the checks were run by the script.
- **A failure of the app container itself.** It was left alone, so that the drill could run next to other checks.

## Running it again

```sh
python3 doc/testing/fixtures/monitor-alerts-161.py \
  deploy/server/operations/monitor.py <app container> http://127.0.0.1:<port>/status <empty work dir>
```

It needs Docker and the `redis:7.4-alpine` image. It never touches the app container.
