#!/usr/bin/env python3
"""Host side of the Redis restart drill (issue 159). Disposable stack only.

Works on the containers <prefix>-app, <prefix>-redis and <prefix>-mongo
(prefix from DRILL_PREFIX, default wf-redis-drill as in compose.yml) and
refuses any prefix that does not start with "wf-", so it cannot touch the
live iitmandi-latex containers.

It runs drill-ui.py in a Playwright container and serves its requests
through files in the output directory: server copies of a document (document
updater and MongoDB), Redis key counts, and the Redis restart itself. While
the drill runs it polls the document updater's and real-time's Redis health
checks inside the app container every 0.2 seconds.

usage: drill-host.py restart|kill|outage|docker-restart [down_seconds]

  restart         redis-cli SHUTDOWN: Redis fsyncs the AOF, saves an RDB and
                  exits cleanly (as on SIGTERM), and starts again at once
  kill            SIGKILL to redis-server, which starts again at once, as
                  after a crash with a restart policy
  outage          SIGKILL, Redis stays down for down_seconds (default 60),
                  then starts
  docker-restart  docker restart -t 10 on the Redis container, so the time
                  Docker itself takes is included

restart, kill and outage need the Redis service from compose.yml, where a
small loop inside the container restarts redis-server unless /data/drill-hold
exists. That keeps Docker's own stop and start time, which varies with the
host's load, out of the measurement.

environment:
  DRILL_ROOT    directory with drill/, creds/, pylib/ and out/ (default: this
                script's parent directory)
  DRILL_PREFIX  container name prefix (default wf-redis-drill)
  DRILL_LABEL   output directory name under out/ (default: the scenario)
  DRILL_LOOP    TeX loop count for the long compile (default 60000000)
  DRILL_BASE    site address (default http://127.0.0.1:18159)
  DRILL_COOKIE  session cookie name (default redis_drill.sid, see drill.env)
"""

import json
import os
import re
import subprocess
import sys
import threading
import time

SCENARIO = sys.argv[1]
assert SCENARIO in ("restart", "kill", "outage", "docker-restart"), __doc__
DOWN = int(sys.argv[2]) if len(sys.argv) > 2 else (60 if SCENARIO == "outage" else 0)
ROOT = os.environ.get("DRILL_ROOT", os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
PREFIX = os.environ.get("DRILL_PREFIX", "wf-redis-drill")
if not PREFIX.startswith("wf-"):
    sys.exit("DRILL_PREFIX must start with wf- (disposable stacks only)")
OUT = os.path.join(ROOT, "out", os.environ.get("DRILL_LABEL", SCENARIO))
APP, REDIS, MONGO = f"{PREFIX}-app", f"{PREFIX}-redis", f"{PREFIX}-mongo"
UI_IMAGE = "mcr.microsoft.com/playwright/python:v1.52.0-noble"


def sh(*cmd, timeout=30):
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except subprocess.TimeoutExpired:
        return 124, "", "timeout"


def redis_cli(*args):
    return sh("docker", "exec", REDIS, "redis-cli", *args, timeout=10)


def mongo_eval(js):
    return sh("docker", "exec", MONGO, "mongosh", "--quiet", "sharelatex", "--eval", js)[1]


root_docs = {}


def root_doc(project_id):
    if project_id not in root_docs:
        root_docs[project_id] = mongo_eval(
            f'print(db.projects.findOne({{_id: ObjectId("{project_id}")}}, {{rootDoc_id: 1}}).rootDoc_id.toString())'
        ).strip()
    return root_docs[project_id]


def snap(project_id):
    """The document updater's copy of main.tex (what the server acknowledged)."""
    doc_id = root_doc(project_id)
    code, out, _ = sh(
        "docker", "exec", APP, "curl", "-s", "-m", "5", "-w", "\n%{http_code}",
        f"http://127.0.0.1:3003/project/{project_id}/doc/{doc_id}",
    )
    body, _, status = out.rpartition("\n")
    res = {"t": time.time(), "docupdater_http": status, "docupdater_text": None}
    if status == "200":
        doc = json.loads(body)
        res["docupdater_text"] = "\n".join(doc["lines"])
        res["docupdater_version"] = doc["version"]
    return res


def mongo(project_id):
    doc_id = root_doc(project_id)
    out = mongo_eval(
        f'const d = db.docs.findOne({{_id: ObjectId("{doc_id}")}}, {{lines: 1, rev: 1}});'
        " print(EJSON.stringify({text: d.lines.join('\\n'), rev: d.rev}))"
    )
    d = json.loads(out)
    rev = d["rev"]
    if isinstance(rev, dict):
        rev = int(list(rev.values())[0])
    return {"t": time.time(), "mongo_text": d["text"], "mongo_rev": rev}


def count_keys(pattern):
    code, out, _ = redis_cli("--scan", "--pattern", pattern)
    if code != 0:
        return None, []
    keys = [l for l in out.splitlines() if l.strip()]
    return len(keys), keys


def redis_stats():
    res = {"t": time.time()}
    for label, pattern in (("sessions", "sess:*"), ("docs_loaded", "doclines:*"),
                           ("UnflushedTime", "UnflushedTime:*")):
        res[label] = count_keys(pattern)[0]
    n, keys = count_keys("ProjectHistory:Ops:*")
    res["history_queues"] = n
    res["history_ops_queued"] = sum(int(redis_cli("LLEN", k)[1].strip() or 0) for k in keys)
    res["dbsize"] = redis_cli("DBSIZE")[1].strip()
    typ = redis_cli("TYPE", "editor-places:holders")[1].strip()
    res["editor_places_holders"] = redis_cli("ZCARD", "editor-places:holders")[1].strip() if typ == "zset" else 0
    code, out, _ = redis_cli("INFO", "persistence")
    for line in out.splitlines():
        if line.startswith(("aof_enabled", "loading:", "aof_last_write_status")):
            k, _, v = line.strip().partition(":")
            res[k] = v
    return res


def wait_redis_ready(timeout=120):
    end = time.time() + timeout
    while time.time() < end:
        code, out, _ = redis_cli("PING")
        if code == 0 and out.strip() == "PONG" and "loading:0" in redis_cli("INFO", "persistence")[1]:
            return time.time()
        time.sleep(0.1)
    return None


def after_ready(projects, t_ready):
    """First document updater copy of each project once Redis is back."""
    res = {}
    for pid in projects:
        end = time.time() + 120
        while time.time() < end:
            s = snap(pid)
            if s["docupdater_http"] == "200":
                s["seconds_after_ready"] = round(s["t"] - t_ready, 2)
                res[pid] = s
                break
            time.sleep(0.2)
        else:
            res[pid] = {"docupdater_http": "timeout"}
    return res


def redis_action(args):
    res = {"scenario": SCENARIO, "down_seconds": DOWN, "t_begin": time.time()}
    if SCENARIO == "docker-restart":
        res["exit"] = sh("docker", "restart", "-t", "10", REDIS, timeout=600)[0]
    elif SCENARIO == "restart":
        res["exit"] = redis_cli("SHUTDOWN")[0]
    else:
        hold = "touch /data/drill-hold; " if SCENARIO == "outage" else ""
        res["exit"] = sh("docker", "exec", REDIS, "sh", "-c",
                         hold + "kill -9 $(pidof redis-server)")[0]
        if SCENARIO == "outage":
            time.sleep(DOWN)
            res["t_start"] = time.time()
            res["start_exit"] = sh("docker", "exec", REDIS, "rm", "-f", "/data/drill-hold")[0]
    res["t_command_returned"] = time.time()
    res["t_ready"] = wait_redis_ready(timeout=600)
    res["after_ready"] = after_ready(args.get("projects", []), res["t_ready"])
    res["logs"] = (lambda c: (c[1] + c[2]).splitlines()[-25:])(
        sh("docker", "logs", "--since", str(int(res["t_begin"]) - 1), REDIS))
    return res


HEALTH_LOOP = (
    "end=$(( $(date +%s) + 1200 )); "
    "while [ $(date +%s) -lt $end ] && [ ! -f /tmp/redisdrillstop ]; do "
    "t=$(date +%s.%N); "
    "du=$(curl -s -o /dev/null -m 1 -w '%{http_code}' http://127.0.0.1:3003/health_check/redis); "
    "rt=$(curl -s -o /dev/null -m 1 -w '%{http_code}' http://127.0.0.1:3026/health_check/redis); "
    "echo \"$t $du $rt\"; sleep 0.2; done"
)


def start_health():
    sh("docker", "exec", APP, "rm", "-f", "/tmp/redisdrillstop")
    return subprocess.Popen(["docker", "exec", APP, "sh", "-c", HEALTH_LOOP],
                            stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True)


def stop_health(proc):
    sh("docker", "exec", APP, "touch", "/tmp/redisdrillstop")
    out, _ = proc.communicate(timeout=60)
    sh("docker", "exec", APP, "rm", "-f", "/tmp/redisdrillstop")
    changes, last = [], None
    for line in out.splitlines():
        parts = line.split()
        if len(parts) != 3:
            continue
        state = {"document-updater": parts[1], "real-time": parts[2]}
        if state != last:
            changes.append({"t": round(float(parts[0]), 3), **state})
            last = state
    return changes


def service_processes():
    """Start time of each Node service in the app container (a change means a restart)."""
    out = sh("docker", "exec", APP, "ps", "-eo", "pid,lstart,args")[1]
    procs = {}
    for line in out.splitlines():
        if "/overleaf/services/" in line and "node" in line:
            parts = line.split()
            svc = line.split("/overleaf/services/")[1].split()[0]
            procs.setdefault(svc, []).append({"pid": parts[0], "started": " ".join(parts[1:6])})
    return procs


def app_log_counts():
    out = {}
    for svc in ("web", "real-time", "document-updater", "project-history", "history-v1"):
        lines = sh("docker", "exec", APP, "cat", f"/var/log/overleaf/{svc}.log", timeout=30)[1].splitlines()
        errors = {}
        for line in lines:
            try:
                entry = json.loads(line)
            except ValueError:
                continue
            if entry.get("level", 0) < 50:
                continue
            msg = re.sub(r"[0-9a-f]{24}", ":id", str(entry.get("msg", "")))[:80]
            key = f"{msg} :: {str((entry.get('err') or {}).get('message', ''))[:60]}"
            errors[key] = errors.get(key, 0) + 1
        out[svc] = {"lines": len(lines), "errors": errors}
    return out


def log_delta(before, after):
    res = {}
    for svc, a in after.items():
        b = before.get(svc, {"lines": 0, "errors": {}})
        errs = {k: v - b["errors"].get(k, 0) for k, v in a["errors"].items() if v > b["errors"].get(k, 0)}
        res[svc] = {"new_lines": a["lines"] - b["lines"], "new_errors": errs}
    return res


def outage_window(health, t_from):
    """First moment either Redis health check failed after t_from, and the first moment both passed again."""
    down = up = None
    for h in health:
        ok = h["document-updater"] == "200" and h["real-time"] == "200"
        if h["t"] < t_from - 1:
            continue
        if down is None and not ok:
            down = h["t"]
        elif down is not None and ok:
            up = h["t"]
            break
    return down, up


def summarise(ui, redis, health, queue):
    t_ready = redis.get("t_ready")
    down, up = outage_window(health, redis["t_begin"])
    summary = {
        "health_checks_failed_at": down, "health_checks_passed_again_at": up,
        "health_check_outage_seconds": round(up - down, 2) if down and up else None,
        "redis_ready_seconds_after_action": round(t_ready - redis["t_begin"], 2) if t_ready else None,
    }
    per_user = {}
    for who in ("user1", "user2"):
        q = [r for r in queue if r["who"] == who]
        during = [r for r in q if r["t1"] >= redis["t_begin"] and r["t0"] <= (up or t_ready or 0)]
        failed = [r for r in during if r.get("http") != 200]
        after = [r for r in q if r["t0"] >= (t_ready or 0) and r.get("http") == 200]
        later_failures = [r for r in q if r["t0"] >= (up or t_ready or 0) + 5 and r.get("http") != 200]
        per_user[who] = {
            "requests_overlapping_outage": len(during),
            "failed": len(failed),
            "failed_statuses": sorted({str(r.get("http")) for r in failed}),
            "redirected_to_login": sum(1 for r in q if "login" in (r.get("location") or "")),
            "slowest_seconds": round(max((r["t1"] - r["t0"] for r in during), default=0), 2),
            "first_ok_after_ready_seconds": round(after[0]["t1"] - t_ready, 2) if after else None,
            "failures_after_recovery": len(later_failures),
            "states_seen": sorted({r.get("state") for r in q if r.get("state")}),
        }
    summary["queue_poll"] = per_user
    return summary



def main():
    os.makedirs(OUT, exist_ok=True)
    os.chmod(OUT, 0o777)
    for name in (APP, REDIS, MONGO):
        if sh("docker", "inspect", name)[0] != 0:
            sys.exit(f"{name} is not running")
    procs_before = service_processes()
    logs_before = app_log_counts()
    stats = {"start": redis_stats()}
    health_proc = start_health()
    ui = subprocess.Popen(
        ["docker", "run", "--rm", "--name", f"{PREFIX}-ui-{SCENARIO}", "--network", "host",
         "--cpus", "4", "--memory", "4g", "--shm-size", "1g",
         "--user", f"{os.getuid()}:{os.getgid()}", "-e", "HOME=/tmp",
         "-e", f"DRILL_LOOP={os.environ.get('DRILL_LOOP', '60000000')}",
         "-e", f"DRILL_BASE={os.environ.get('DRILL_BASE', 'http://127.0.0.1:18159')}",
         "-e", f"DRILL_COOKIE={os.environ.get('DRILL_COOKIE', 'redis_drill.sid')}",
         "-e", "PYTHONPATH=/pylib", "-v", f"{ROOT}/pylib:/pylib:ro",
         "-v", f"{OUT}:/out", "-v", f"{ROOT}/drill:/drill:ro", "-v", f"{ROOT}/creds:/creds:ro",
         UI_IMAGE, "python3", "-u", "/drill/drill-ui.py", "/out", SCENARIO],
        stdout=open(os.path.join(OUT, "ui.log"), "w"), stderr=subprocess.STDOUT,
    )
    redis_result, threads = {}, []

    def write_res(n, res):
        tmp = os.path.join(OUT, f"res-{n}.json.tmp")
        with open(tmp, "w") as f:
            json.dump(res, f)
        os.rename(tmp, os.path.join(OUT, f"res-{n}.json"))

    def run_redis_action(n, args):
        res = redis_action(args)
        redis_result.update(res)
        stats["after_ready"] = redis_stats()
        write_res(n, res)

    n = 0
    while True:
        n += 1
        path = os.path.join(OUT, f"req-{n}.json")
        while not os.path.exists(path) and ui.poll() is None:
            time.sleep(0.05)
        if not os.path.exists(path):
            break
        with open(path) as f:
            req = json.load(f)
        action, args = req["action"], req["args"]
        if action == "done":
            break
        if action == SCENARIO:
            th = threading.Thread(target=run_redis_action, args=(n, args))
            th.start()
            threads.append(th)
            continue
        try:
            if action == "snap":
                res = snap(args["project_id"])
            elif action == "mongo":
                res = mongo(args["project_id"])
            elif action == "redisstats":
                res = stats[args.get("label", f"req{n}")] = redis_stats()
            else:
                res = {"error": f"unknown action {action}"}
        except Exception as e:
            res = {"error": repr(e)[:300]}
        write_res(n, res)
    ui.wait(timeout=900)
    for th in threads:
        th.join()
    health = stop_health(health_proc)
    stats["end"] = redis_stats()
    queue_path = os.path.join(OUT, "queue-poll.json")
    queue = json.load(open(queue_path)) if os.path.exists(queue_path) else []
    ui_result_path = os.path.join(OUT, "ui-result.json")
    ui_result = json.load(open(ui_result_path)) if os.path.exists(ui_result_path) else {}
    host = {
        "scenario": SCENARIO, "prefix": PREFIX,
        "redis": {k: v for k, v in redis_result.items() if k != "after_ready"},
        "redis_stats": stats, "health": health,
        "service_processes": {"before": procs_before, "after": service_processes()},
        "app_log_delta": log_delta(logs_before, app_log_counts()),
        "summary": summarise(ui_result, redis_result, health, queue) if redis_result else None,
        "ui_exit": ui.returncode,
    }
    with open(os.path.join(OUT, "host.json"), "w") as f:
        json.dump(host, f, indent=1)
    print(f"ui exit {ui.returncode}; results in {OUT}")


if __name__ == "__main__":
    main()
