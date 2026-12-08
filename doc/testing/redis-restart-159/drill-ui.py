"""Browser side of the Redis restart drill (issue 159). Disposable stack only.

Two signed-in users. User 1 has a project whose compile runs for about a
minute and types into main.tex; user 2 has a small project with one saved
edit and leaves it alone. While user 1's compile runs and user 1 types, the
host side (drill-host.py) restarts Redis. This script records:

- the server copy of both documents before and after (SHA-256), and whether
  any line typed before, during or after the restart is missing or doubled;
- what each editor shows (saving, lost connection, errors);
- every compile request and its result;
- a poll of each user's compile queue status every half second with the
  user's own session cookie, so session and queue recovery can be timed.

It talks to drill-host.py through files in the output directory: it writes
req-N.json and waits for res-N.json. Passwords and cookies are never written.
"""

import hashlib
import io
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
import zipfile

from playwright.sync_api import sync_playwright

BASE = os.environ.get("DRILL_BASE", "http://127.0.0.1:18159")
COOKIE_NAME = os.environ.get("DRILL_COOKIE", "redis_drill.sid")
OUT = sys.argv[1]
SCENARIO = sys.argv[2]  # restart, kill or outage
CREDS = "/creds/creds"  # two lines: email password
LOOP_COUNT = int(os.environ.get("DRILL_LOOP", "60000000"))

seq = 0
events = []


def now():
    return time.time()


def log(kind, **data):
    entry = {"t": round(now(), 3), "kind": kind, **data}
    events.append(entry)
    print(json.dumps(entry), flush=True)


def sha(text):
    return hashlib.sha256(text.encode()).hexdigest() if text is not None else None


def host(action, wait=True, timeout=180, **args):
    global seq
    seq += 1
    n = seq
    tmp = os.path.join(OUT, f"req-{n}.json.tmp")
    with open(tmp, "w") as f:
        json.dump({"action": action, "args": args, "t": now()}, f)
    os.rename(tmp, os.path.join(OUT, f"req-{n}.json"))
    return host_wait(n, timeout) if wait else n


def host_wait(n, timeout=180):
    path = os.path.join(OUT, f"res-{n}.json")
    end = now() + timeout
    while now() < end:
        if os.path.exists(path):
            with open(path) as f:
                return json.load(f)
        time.sleep(0.1)
    raise RuntimeError(f"host request {n} timed out")


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


class QueuePoller:
    """GET /project/:id/compile/queue every half second for each user.

    Each request runs in its own thread, so a request that hangs while Redis
    is down does not delay the next one.
    """

    def __init__(self, targets):
        self.targets = targets  # list of (who, project_id, cookie_value)
        self.results = []
        self.lock = threading.Lock()
        self.stop = threading.Event()
        self.opener = urllib.request.build_opener(NoRedirect)
        self.thread = threading.Thread(target=self.loop, daemon=True)
        self.workers = []

    def one(self, who, project_id, cookie):
        t0 = now()
        req = urllib.request.Request(
            f"{BASE}/project/{project_id}/compile/queue",
            headers={"Cookie": f"{COOKIE_NAME}={cookie}", "Accept": "application/json"},
        )
        res = {"who": who, "t0": round(t0, 3)}
        try:
            with self.opener.open(req, timeout=45) as r:
                res["http"] = r.status
                body = json.loads(r.read().decode())
                res.update({k: body.get(k) for k in ("state", "running", "waiting", "position")})
        except urllib.error.HTTPError as e:
            res["http"] = e.code
            loc = e.headers.get("Location")
            if loc:
                res["location"] = loc.replace(BASE, "")
        except Exception as e:
            res["http"] = None
            res["error"] = type(e).__name__
        res["t1"] = round(now(), 3)
        with self.lock:
            self.results.append(res)

    def loop(self):
        while not self.stop.is_set():
            for who, pid, cookie in self.targets:
                th = threading.Thread(target=self.one, args=(who, pid, cookie), daemon=True)
                th.start()
                self.workers.append(th)
            self.stop.wait(0.5)

    def start(self):
        self.thread.start()

    def finish(self):
        self.stop.set()
        self.thread.join()
        for th in self.workers:
            th.join(timeout=60)
        return sorted(self.results, key=lambda r: r["t0"])


MONITOR_JS = r"""
() => {
  if (window.__drill) return
  window.__drill = { log: [], last: '' }
  const tick = () => {
    const text = document.body ? document.body.innerText : ''
    const btn = document.querySelector('button.compile-button')
    const flags = []
    if (/Lost Connection/i.test(text)) flags.push('lost-connection')
    if (/Reconnecting\b/i.test(text)) flags.push('reconnecting')
    if (/Connection lost with unsaved changes/i.test(text)) flags.push('unsaved-locked')
    if (/unsaved changes/i.test(text)) flags.push('unsaved')
    if (/Out of sync/i.test(text)) flags.push('out-of-sync')
    if (/Server Error/.test(text)) flags.push('server-error')
    if (/Something went wrong/i.test(text)) flags.push('something-went-wrong')
    if (btn && /Compiling|queued|paused|waiting/i.test(btn.innerText)) flags.push('compiling')
    const alerts = Array.from(document.querySelectorAll('.notification-content, .alert, [role=alert]'))
      .map(e => e.innerText.trim().replace(/\s+/g, ' ').replace(/\(\d+ seconds? of/, '(N seconds of').replace(/in \d+ secs/, 'in N secs').slice(0, 160))
      .filter(Boolean)
    const state = flags.join(',') + ' | ' + alerts.join(' || ')
    if (state !== window.__drill.last) {
      window.__drill.last = state
      window.__drill.log.push({ t: Date.now() / 1000, flags, alerts })
    }
  }
  setInterval(tick, 200)
  tick()
}
"""

EDITOR_TEXT_JS = r"""
() => {
  const el = document.querySelector('.cm-content')
  if (!el) return null
  const view = el.cmView && el.cmView.view
  if (view && view.state) return view.state.doc.toString()
  return Array.from(el.querySelectorAll('.cm-line')).map(l => l.textContent).join('\n')
}
"""


def login(context, email, password, who):
    page = context.new_page()
    page.goto(f"{BASE}/login")
    page.fill("input[name=email]", email)
    page.fill("input[name=password]", password)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(r".*/project.*"), timeout=60000)
    log("login", who=who)
    return page


def new_project(page, name):
    token = page.locator("meta[name=ol-csrfToken]").get_attribute("content")
    r = page.request.post(
        f"{BASE}/project/new",
        data={"projectName": name, "template": "none"},
        headers={"X-Csrf-Token": token},
    )
    return r.json()["project_id"]


def open_editor(page, project_id, who):
    t0 = now()
    page.goto(f"{BASE}/project/{project_id}")
    page.wait_for_selector(".cm-content", timeout=120000)
    page.evaluate(MONITOR_JS)
    page.keyboard.press("Escape")
    log("editor-open", who=who, seconds=round(now() - t0, 2))


def compile_busy(page):
    return page.evaluate(
        "() => { const b = document.querySelector('button.compile-button');"
        " return b ? (b.disabled || /Compiling|queued|paused|waiting/i.test(b.innerText)) : true }"
    )


def wait_compile_idle(page, timeout=240):
    end = now() + timeout
    while now() < end:
        if not compile_busy(page):
            return True
        time.sleep(0.25)
    return False


def editor_text(page):
    return page.evaluate(EDITOR_TEXT_JS)


def set_document(page, text):
    page.click(".cm-content")
    page.keyboard.press("Control+a")
    page.keyboard.press("Delete")
    page.keyboard.insert_text(text)


def type_line(page, line, delay):
    page.click(".cm-content")
    page.keyboard.press("Control+End")
    page.keyboard.press("Enter")
    page.keyboard.type(line, delay=delay)


def out_of_sync_shown(page):
    return page.evaluate("() => !!document.querySelector('.out-of-sync-modal')")


def wait_acked(project_id, lines, timeout=120, page=None):
    """Poll the document updater until every line is in main.tex.

    With a page, also stop when the editor shows its Out of sync dialog.
    Returns (seconds or None, last snapshot, out_of_sync).
    """
    t0 = now()
    last = None
    while now() < t0 + timeout:
        snap = host("snap", project_id=project_id)
        last = snap
        text = snap.get("docupdater_text")
        if text is not None and all(l in text for l in lines):
            return round(now() - t0, 2), snap, False
        if page is not None and out_of_sync_shown(page):
            return None, last, True
        time.sleep(0.5)
    return None, last, False


def handle_out_of_sync(page, who, lines, ui_states):
    """Record the Out of sync dialog, check its local copy, then reload as a user would."""
    t = now()
    page.screenshot(path=os.path.join(OUT, f"oos-{who}.png"))
    ui_states.setdefault(who, []).extend(page.evaluate("() => window.__drill ? window.__drill.log : []"))
    page.get_by_role("button", name=re.compile("Show Local File Contents", re.I)).click()
    local = page.locator(".out-of-sync-modal textarea").input_value()
    page.screenshot(path=os.path.join(OUT, f"oos-{who}-local-copy.png"))
    in_local = {l.split()[1]: l in local for l in lines}
    page.get_by_role("button", name=re.compile("Reload editor", re.I)).click()
    # While Redis is still away the reload shows an error page; reload again
    # every few seconds, as a user would, until the editor opens.
    attempts = []
    url = page.url
    while True:
        try:
            page.wait_for_selector(".cm-content", timeout=20000)
            break
        except Exception:
            title = page.title()
            attempts.append({"t": round(now(), 3), "title": title})
            if len(attempts) == 1:
                page.screenshot(path=os.path.join(OUT, f"oos-{who}-reload-failed.png"))
            if now() - t > 600:
                raise
            page.goto(url, timeout=60000)
    page.evaluate(MONITOR_JS)
    page.keyboard.press("Escape")
    info = {"t": round(t, 3), "lines_in_local_copy": in_local,
            "failed_reloads": attempts, "editor_back_seconds": round(now() - t, 2)}
    log("out-of-sync", who=who, **info)
    return info


def split_test_variant(page, name):
    return page.evaluate(
        "(name) => { const m = document.querySelector('meta[name=\"ol-splitTestVariants\"]');"
        " try { return (JSON.parse(m.content) || {})[name] || 'default' } catch (e) { return null } }",
        name,
    )


def session_cookie(context):
    for c in context.cookies():
        if c["name"] == COOKIE_NAME:
            return c["value"]
    raise RuntimeError("no session cookie")


def main():
    with open(CREDS) as f:
        (e1, p1), (e2, p2) = [l.split() for l in f.read().splitlines()[:2]]

    compile_events = []
    result = {"scenario": SCENARIO}
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True)
        ctx1 = browser.new_context(viewport={"width": 1500, "height": 900})
        ctx2 = browser.new_context(viewport={"width": 1500, "height": 900})

        def watch_compiles(page, who):
            def on_response(resp):
                if re.search(r"/project/[0-9a-f]{24}/compile\b", resp.url) and resp.request.method == "POST":
                    try:
                        body = resp.json()
                    except Exception:
                        body = {}
                    timing = resp.request.timing
                    started = timing["startTime"] / 1000
                    entry = {"t": round(now(), 3), "who": who, "http": resp.status,
                             "status": body.get("status"),
                             "request_started": round(started, 3),
                             "response_ended": round(started + max(timing["responseEnd"], 0) / 1000, 3),
                             "compile_e2e_ms": (body.get("timings") or {}).get("compileE2E")}
                    compile_events.append(entry)
                    log("compile-response", **entry)

            page.on("response", on_response)

        page1 = login(ctx1, e1, p1, "user1")
        page2 = login(ctx2, e2, p2, "user2")
        pid1 = new_project(page1, f"redis-drill-{SCENARIO}-long-compile")
        pid2 = new_project(page2, f"redis-drill-{SCENARIO}-small")
        result["projects"] = {"user1": pid1, "user2": pid2}
        log("projects", user1=pid1, user2=pid2)

        watch_compiles(page1, "user1")
        watch_compiles(page2, "user2")
        open_editor(page1, pid1, "user1")
        open_editor(page2, pid2, "user2")
        wait_compile_idle(page1)
        wait_compile_idle(page2)
        ui_states = {}
        result["intermittent_connection_improvements"] = split_test_variant(
            page1, "intermittent-connection-improvements")
        log("split-test", intermittent_connection_improvements=result["intermittent_connection_improvements"])

        doc = (
            "\\documentclass{article}\n"
            "\\newcount\\drillcount\n"
            "\\begin{document}\n"
            "Redis restart drill, " + SCENARIO + ".\n\n"
            "\\loop\\advance\\drillcount by 1 \\ifnum\\drillcount<" + str(LOOP_COUNT) + " \\repeat\n"
            "Counted to \\the\\drillcount.\n"
            "\\end{document}\n"
            "% Lines below are typed during the drill.\n"
            "% start"
        )
        set_document(page1, doc)
        secs, _, _ = wait_acked(pid1, ["% start"])
        log("initial-doc-acked", seconds=secs)

        # User 2: one saved edit, then nothing until the end
        u2_line = f"% U2 saved before redis {SCENARIO}, not edited again"
        type_line(page2, u2_line, delay=15)
        secs, snap_u2, _ = wait_acked(pid2, [u2_line])
        log("U2-acked", seconds=secs, sha256=sha(snap_u2["docupdater_text"]),
            version=snap_u2.get("docupdater_version"))

        # User 1: acknowledged before the restart
        a_lines = [f"% A{i} acknowledged before redis {SCENARIO}" for i in range(1, 4)]
        for line in a_lines:
            type_line(page1, line, delay=15)
        secs, snap_a, _ = wait_acked(pid1, a_lines)
        a_text = snap_a["docupdater_text"]
        log("A-acked", seconds=secs, version=snap_a.get("docupdater_version"), sha256=sha(a_text))
        page1.screenshot(path=os.path.join(OUT, "1-before-user1.png"))

        poller = QueuePoller([("user1", pid1, session_cookie(ctx1)),
                              ("user2", pid2, session_cookie(ctx2))])
        poller.start()

        page1.click("button.compile-button")
        t_compile = now()
        log("compile-clicked", who="user1")
        page1.wait_for_function(
            "() => { const b = document.querySelector('button.compile-button'); return b && /Compiling/i.test(b.innerText) }",
            timeout=20000,
        )
        time.sleep(4)

        # Server copies just before Redis goes away
        pre = {
            "user1_docupdater": host("snap", project_id=pid1),
            "user2_docupdater": host("snap", project_id=pid2),
            "user1_mongo": host("mongo", project_id=pid1),
            "user2_mongo": host("mongo", project_id=pid2),
            "redis": host("redisstats", label="pre"),
        }
        result["pre"] = {
            "user1_docupdater_sha256": sha(pre["user1_docupdater"].get("docupdater_text")),
            "user1_docupdater_version": pre["user1_docupdater"].get("docupdater_version"),
            "user1_mongo_sha256": sha(pre["user1_mongo"].get("mongo_text")),
            "user2_docupdater_sha256": sha(pre["user2_docupdater"].get("docupdater_text")),
            "user2_docupdater_version": pre["user2_docupdater"].get("docupdater_version"),
            "user2_mongo_sha256": sha(pre["user2_mongo"].get("mongo_text")),
            "user1_only_in_redis": pre["user1_docupdater"].get("docupdater_text") != pre["user1_mongo"].get("mongo_text"),
            "unflushed_docs": pre["redis"].get("UnflushedTime"),
        }
        log("pre-snapshot", **result["pre"])

        req = host(SCENARIO, wait=False, projects=[pid1, pid2])
        log("redis-action-requested", scenario=SCENARIO,
            compile_seconds_so_far=round(now() - t_compile, 2))
        # B lines are typed straight away, while Redis goes down and comes back
        b_lines = [f"% B{i} typed while redis restarts {SCENARIO}" for i in range(1, 4)]
        b_typed = []
        user2_compile_t = None
        for i, line in enumerate(b_lines):
            t_typed0 = now()
            type_line(page1, line, delay=60)
            b_typed.append({"line": f"B{i + 1}", "typing_started": round(t_typed0, 3),
                            "typed": round(now(), 3)})
            if i == 0:
                page2.click("button.compile-button")
                user2_compile_t = now()
                log("compile-clicked", who="user2")
        page1.screenshot(path=os.path.join(OUT, "2-during-user1.png"))
        page2.screenshot(path=os.path.join(OUT, "2-during-user2.png"))
        # A fresh page load with user 1's session while Redis is away
        ctx3 = browser.new_context()
        ctx3.add_cookies(ctx1.cookies())
        probe = ctx3.new_page()
        t0 = now()
        try:
            r = probe.goto(f"{BASE}/project", timeout=60000)
            result["page_load_during"] = {"started": round(t0, 3), "http": r.status if r else None,
                                          "seconds": round(now() - t0, 2), "title": probe.title()}
            probe.screenshot(path=os.path.join(OUT, "2-during-page-load.png"))
        except Exception as err:
            result["page_load_during"] = {"started": round(t0, 3), "error": str(err)[:200]}
        log("page-load-during-restart", **result["page_load_during"])
        ctx3.close()

        secs, _, oos = wait_acked(pid1, b_lines, timeout=240, page=page1)
        t_b = now()
        if secs is None and not oos:
            secs, _, oos = wait_acked(pid1, b_lines, timeout=5, page=page1)
        result["out_of_sync"] = handle_out_of_sync(page1, "user1", b_lines, ui_states) if oos else None
        b_snap = host("snap", project_id=pid1)
        b_saved = [l for l in b_lines if l in (b_snap.get("docupdater_text") or "")]
        for b in b_typed:
            b["saved"] = any(l.split()[1] == b["line"] for l in b_saved)
        result["b_lines"] = {"saved_seconds_after_last_typed": round(t_b - b_typed[-1]["typed"], 2) if secs is not None else None,
                             "typed": b_typed}
        log("B-lines", **result["b_lines"])

        redis_res = host_wait(req, timeout=300)
        result["redis"] = {k: v for k, v in redis_res.items() if k not in ("logs", "after_ready")}
        after = redis_res.get("after_ready", {})
        u1_after = after.get(pid1, {})
        u2_after = after.get(pid2, {})
        result["after_ready"] = {
            "user1_docupdater_sha256": sha(u1_after.get("docupdater_text")),
            "user1_starts_with_acknowledged_A": (u1_after.get("docupdater_text") or "").startswith(a_text),
            "user1_seconds_until_docupdater_served": u1_after.get("seconds_after_ready"),
            "user2_docupdater_sha256": sha(u2_after.get("docupdater_text")),
            "user2_version": u2_after.get("docupdater_version"),
            "user2_same_as_pre": u2_after.get("docupdater_text") == pre["user2_docupdater"].get("docupdater_text"),
        }
        log("after-ready-snapshot", **result["after_ready"])

        idle1 = wait_compile_idle(page1, timeout=300)
        log("compile-finished", who="user1", idle=idle1, seconds_since_click=round(now() - t_compile, 2))
        page1.screenshot(path=os.path.join(OUT, "3-after-compile-user1.png"))
        idle2 = wait_compile_idle(page2, timeout=300)
        log("compile-finished", who="user2", idle=idle2,
            seconds_since_click=round(now() - user2_compile_t, 2))
        page2.screenshot(path=os.path.join(OUT, "3-after-compile-user2.png"))

        c_lines = [f"% C{i} typed after redis {SCENARIO}" for i in range(1, 4)]
        for line in c_lines:
            type_line(page1, line, delay=15)
        secs, _, _ = wait_acked(pid1, c_lines, page=page1)
        log("C-acked", seconds=secs)

        for page, who in ((page1, "user1"), (page2, "user2")):
            t0 = now()
            page.click("button.compile-button")
            time.sleep(1)
            ok = wait_compile_idle(page, timeout=300)
            log("recompile-after", who=who, idle=ok, seconds=round(now() - t0, 2))
        page1.screenshot(path=os.path.join(OUT, "4-recompiled-user1.png"))
        page2.screenshot(path=os.path.join(OUT, "4-recompiled-user2.png"))

        queue = poller.finish()
        with open(os.path.join(OUT, "queue-poll.json"), "w") as f:
            json.dump(queue, f, indent=0)
        result["queue_end"] = {who: next((q for q in reversed(queue) if q["who"] == who and q.get("http") == 200), None)
                               for who in ("user1", "user2")}

        sessions = {}
        for page, who in ((page1, "user1"), (page2, "user2")):
            r = page.request.get(f"{BASE}/user/settings", max_redirects=0)
            sessions[who] = {"http": r.status, "location": r.headers.get("location")}
        result["sessions_end"] = sessions
        log("session-check", **sessions)

        final = host("snap", project_id=pid1)
        server_text = final["docupdater_text"]
        all_lines = a_lines + b_saved + c_lines
        editor = editor_text(page1)
        result["user1_final"] = {
            "docupdater_sha256": sha(server_text),
            "version": final.get("docupdater_version"),
            "editor_matches_server": editor == server_text,
            "starts_with_acknowledged_A": server_text.startswith(a_text),
            "missing_lines": [l for l in all_lines if l not in server_text],
            "doubled_lines": [l for l in a_lines + b_lines + c_lines if server_text.count(l) > 1],
            "b_lines_not_saved": [l for l in b_lines if l not in server_text],
        }
        log("content-check", **result["user1_final"])

        for page, who in ((page1, "user1"), (page2, "user2")):
            ui_states.setdefault(who, []).extend(page.evaluate("() => window.__drill ? window.__drill.log : []"))

        page1.reload()
        page1.wait_for_selector(".cm-content", timeout=120000)
        time.sleep(2)
        reloaded = editor_text(page1)
        result["user1_final"]["reload_matches_server"] = reloaded == server_text
        page1.screenshot(path=os.path.join(OUT, "5-reloaded-user1.png"))
        r = page1.request.get(f"{BASE}/project/{pid1}/download/zip")
        zipped = zipfile.ZipFile(io.BytesIO(r.body())).read("main.tex").decode()
        result["user1_final"]["zip_matches_server"] = zipped == server_text
        log("reload-zip-check", reload=reloaded == server_text, zip=zipped == server_text)

        # A ZIP download flushes the project from Redis to MongoDB first.
        # (Leaving the editor only queues a flush, which this server does not
        # process; see the write-up.)
        r = page2.request.get(f"{BASE}/project/{pid2}/download/zip")
        zipped2 = zipfile.ZipFile(io.BytesIO(r.body())).read("main.tex").decode()
        m1 = host("mongo", project_id=pid1)
        m2 = host("mongo", project_id=pid2)
        result["mongo_end"] = {
            "user1_sha256": sha(m1.get("mongo_text")),
            "user1_matches_server": m1.get("mongo_text") == server_text,
            "user2_zip_matches_pre": zipped2 == pre["user2_docupdater"].get("docupdater_text"),
            "user2_sha256": sha(m2.get("mongo_text")),
            "user2_matches_pre": m2.get("mongo_text") == pre["user2_docupdater"].get("docupdater_text"),
        }
        log("mongo-check", **result["mongo_end"])

        with open(os.path.join(OUT, "ui-states.json"), "w") as f:
            json.dump(ui_states, f, indent=1)
        with open(os.path.join(OUT, "compiles.json"), "w") as f:
            json.dump(compile_events, f, indent=1)
        browser.close()

    with open(os.path.join(OUT, "ui-result.json"), "w") as f:
        json.dump(result, f, indent=1)
    with open(os.path.join(OUT, "events.json"), "w") as f:
        json.dump(events, f, indent=1)
    host("done", wait=False)


if __name__ == "__main__":
    try:
        main()
    except Exception as err:
        log("error", error=repr(err)[:500])
        with open(os.path.join(OUT, "events.json"), "w") as f:
            json.dump(events, f, indent=1)
        host("done", wait=False)
        raise
