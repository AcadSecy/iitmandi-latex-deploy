"""Two-session browser driver for the deploy interruption drill (issue 119).

setup: account 1 creates a synthetic project whose main.tex pauses 50 s in TeX
       while it contains DRILL-COMPILE and not RECOVERED.
run:   both accounts open it and make acknowledged edits, the second account
       drops offline with an unsaved edit, the first starts a compile, then
       /work/go asks the host to deploy. The first account keeps typing
       through the stop; the second comes back online during the outage.
       After recovery both compile until a PDF arrives, and the ZIP, the
       editors and the PDF are compared. Everything each browser sees is
       logged to /work/events.jsonl with screenshots and videos.
Passwords are read from /secrets/accounts and never printed.
DRILL_APP names the drill app container (it starts with wf-).
"""
import asyncio
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.async_api import async_playwright

URL = "http://127.0.0.1:18119"
WORK = Path("/work")
SHOTS = WORK / "shots"
EVENTS = (WORK / "events.jsonl").open("a")
T0 = None

DOC = r"""\documentclass{article}
\begin{document}
\immediate\write18{grep -q 'DRILL-[C]OMPILE' main.tex && ! grep -q 'RE[C]OVERED' main.tex && sleep 50 || true}
Deploy drill document.

A-LINE:

B-LINE:
\end{document}
"""


def log(kind, **data):
    now = time.time()
    rec = {"t": round(now, 3), "rel": round(now - T0, 3) if T0 else None, "kind": kind, **data}
    EVENTS.write(json.dumps(rec) + "\n")
    EVENTS.flush()
    print(json.dumps(rec), flush=True)


def accounts():
    lines = [l.split() for l in Path("/secrets/accounts").read_text().splitlines() if l.strip()]
    return lines[0], lines[1]


def status():
    try:
        with urllib.request.urlopen(URL + "/status", timeout=3) as r:
            return r.status, r.read(80).decode(errors="replace")
    except urllib.error.HTTPError as e:
        return e.code, ""
    except Exception as e:  # connection refused/reset
        return 0, type(e).__name__


async def login(browser, account, name, video=True):
    ctx = await browser.new_context(
        viewport={"width": 1280, "height": 800},
        accept_downloads=True,
        record_video_dir=str(WORK / "video" / name) if video else None,
        record_video_size={"width": 960, "height": 600} if video else None,
    )
    page = await ctx.new_page()
    await page.goto(URL + "/login")
    token = await page.locator('meta[name="ol-csrfToken"]').get_attribute("content")
    resp = await ctx.request.post(URL + "/login", headers={"X-Csrf-Token": token, "Accept": "application/json"},
                                  data={"email": account[0], "password": account[1], "_csrf": token})
    assert resp.status == 200, resp.status
    await page.goto(URL + "/project")
    log("login", who=name, status=resp.status, landed=page.url[-20:])
    return ctx, page


async def compiling(page):
    try:
        return await page.get_by_text("Compiling", exact=False).count() > 0
    except Exception:
        return True


def editor(page):
    return page.locator('.cm-content[contenteditable="true"]').first


async def editor_text(page):
    try:
        return await page.locator(".cm-content").first.inner_text(timeout=1500)
    except Exception:
        return None


async def go_line_end(page, prefix):
    """Put the caret at the end of the line starting with prefix."""
    await editor(page).click()
    await page.keyboard.press("Control+Home")
    for _ in range(12):
        line = await page.evaluate("() => { const s = window.getSelection(); const n = s.anchorNode; return (n && (n.nodeType === 3 ? n.parentElement : n).closest('.cm-line')?.innerText) || '' }")
        if line.startswith(prefix):
            await page.keyboard.press("End")
            return
        await page.keyboard.press("ArrowDown")
    raise RuntimeError("line not found: " + prefix)


async def setup():
    a, _ = accounts()
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
        ctx, page = await login(browser, a, "A", video=False)
        token = await page.locator('meta[name="ol-csrfToken"]').get_attribute("content")
        r = await ctx.request.post(URL + "/project/new", headers={"X-Csrf-Token": token, "Accept": "application/json"},
                                   data={"projectName": "Deploy interruption drill", "template": "blank"})
        assert r.status == 200, (r.status, (await r.text())[:200])
        project = (await r.json())["project_id"]
        await page.goto(f"{URL}/project/{project}")
        await editor(page).wait_for(timeout=60000)
        await editor(page).click()
        await page.keyboard.press("Control+a")
        await page.keyboard.insert_text(DOC)
        await asyncio.sleep(4)
        await page.reload()
        await editor(page).wait_for(timeout=60000)
        text = await editor_text(page)
        assert "A-LINE:" in text and "sleep 50" in text, text
        (WORK / "state.json").write_text(json.dumps({"project": project}))
        log("setup", project=project)
        await browser.close()


class Session:
    def __init__(self, name, ctx, page):
        self.name, self.ctx, self.page = name, ctx, page
        self.sockets, self.offline = [], False
        self.last_state = None
        self.last_pdf = None
        self.compile_results = []

    def hook(self, project):
        page, name = self.page, self.name
        page.on("framenavigated", lambda f: f == page.main_frame and log("navigated", who=name, url=f.url))
        page.on("websocket", lambda ws: (log("ws_open", who=name, url=ws.url[-40:]),
                                          ws.on("close", lambda _: log("ws_close", who=name))))
        page.on("console", lambda m: m.type == "error" and log("console_error", who=name, text=m.text[:200]))

        async def on_dialog(d):
            log("dialog", who=name, type=d.type, message=d.message[:200])
            await d.accept()
        page.on("dialog", on_dialog)

        def on_request(req):
            if re.search(r"/project/[0-9a-f]{24}/compile", req.url):
                log("compile_request", who=name, url=req.url.split("?")[0][-60:])
        page.on("request", on_request)

        async def on_response(resp):
            u = resp.url
            if re.search(r"/project/[0-9a-f]{24}/compile", u):
                body = None
                try:
                    j = await resp.json()
                    body = {"status": j.get("status"), "files": [f.get("path") for f in j.get("outputFiles", [])][:6]}
                    for f in j.get("outputFiles", []):
                        if f.get("path") == "output.pdf" and f.get("url") and j.get("status") == "success":
                            self.last_pdf = f["url"]
                except Exception:
                    pass
                log("compile_response", who=name, http=resp.status, body=body)
                if "/compile/queue" not in u:
                    self.compile_results.append((resp.status, (body or {}).get("status") or "http-%d" % resp.status))
                elif body and body.get("status"):
                    self.compile_results.append((resp.status, body["status"]))
            elif resp.request.resource_type == "document":
                log("document_response", who=name, http=resp.status, url=u[-60:])
        page.on("response", lambda r: asyncio.ensure_future(on_response(r)))
        page.on("requestfailed", lambda req: ("/compile" in req.url or req.resource_type == "document") and
                log("request_failed", who=name, url=req.url.split("?")[0][-60:], failure=req.failure))

    async def observe(self, tag=None):
        """Record what the user can see right now: page kind, modal, alerts, editability."""
        for _ in range(5):
            try:
                return await self._observe(tag)
            except Exception as e:  # the page navigated while it was being read
                log("observe_retry", who=self.name, error=type(e).__name__)
                await asyncio.sleep(0.5)
        return self.last_state or {"page": "unknown", "editable": False, "notes": []}

    async def _observe(self, tag=None):
        page = self.page
        try:
            body = await page.evaluate("() => document.body ? document.body.innerText.slice(0, 4000) : ''")
        except Exception as e:
            body = "<eval failed: %s>" % type(e).__name__
        editable = await page.locator('.cm-content[contenteditable="true"]').count() > 0
        kind = "editor" if await page.locator(".cm-content").count() else (
            "maintenance" if "down for maintenance" in body else
            "bad_gateway" if "502 Bad Gateway" in body else
            "browser_error" if ("ERR_" in body or "This site can" in body or body.strip() == "") else "other")
        notes = []
        for pat in ["Please wait", "performing maintenance", "Disconnected", "Lost connection", "Reconnecting",
                    "Try now", "click to reconnect", "waiting to sync", "unsaved", "Server Error", "Compiling",
                    "Something went wrong", "rendering error", "No PDF", "Recompile"]:
            if pat.lower() in body.lower():
                notes.append(pat)
        state = {"page": kind, "editable": editable, "notes": notes}
        if state != self.last_state or tag:
            log("view", who=self.name, tag=tag, **state, excerpt=body[:160].replace("\n", " | "))
            self.last_state = state
        return state

    async def shot(self, label):
        try:
            await self.page.screenshot(path=str(SHOTS / f"{self.name}-{label}.png"), timeout=5000)
        except Exception as e:
            log("shot_failed", who=self.name, label=label, error=type(e).__name__)


async def run():
    global T0
    SHOTS.mkdir(parents=True, exist_ok=True)
    project = json.loads((WORK / "state.json").read_text())["project"]
    purl = f"{URL}/project/{project}"
    a_acc, b_acc = accounts()
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--disable-dev-shm-usage"])
        actx, apage = await login(browser, a_acc, "A")
        bctx, bpage = await login(browser, b_acc, "B")
        A, B = Session("A", actx, apage), Session("B", bctx, bpage)

        async def route_b(ws):
            if B.offline:
                await ws.close(code=1001, reason="drill offline")
                return
            ws.connect_to_server()
            B.sockets.append(ws)
        await bctx.route_web_socket(re.compile(r"/socket\.io/"), route_b)
        A.hook(project)
        B.hook(project)

        await apage.goto(purl)
        await editor(apage).wait_for(timeout=60000)
        log("opened", who="A")
        # Let the compiles started by opening the project finish first.
        await asyncio.sleep(3)
        await bpage.goto(purl)
        await editor(bpage).wait_for(timeout=60000)
        log("opened", who="B")
        for _ in range(60):
            if not await apage.get_by_text("Compiling", exact=False).count() and not await bpage.get_by_text("Compiling", exact=False).count():
                break
            await asyncio.sleep(3)
        log("load_compiles_done")
        await A.shot("00-opened")
        await B.shot("00-opened")

        # Acknowledged edits: each marker must reach the other browser through the server.
        await go_line_end(apage, "A-LINE:")
        await apage.keyboard.insert_text(" A-ACKED-1 DRILL-COMPILE")
        await go_line_end(bpage, "B-LINE:")
        await bpage.keyboard.insert_text(" B-ACKED-1")
        for _ in range(40):
            at, bt = await editor_text(apage), await editor_text(bpage)
            if at and bt and "B-ACKED-1" in at and "A-ACKED-1" in bt:
                break
            await asyncio.sleep(0.5)
        else:
            raise RuntimeError("acknowledged markers did not cross between browsers")
        log("acked", detail="A-ACKED-1 visible in B and B-ACKED-1 visible in A")
        await A.shot("01-acked")
        await B.shot("01-acked")

        # B loses its connection and types an edit that cannot be acknowledged.
        B.offline = True
        await bctx.set_offline(True)
        for ws in B.sockets:
            try:
                await ws.close(code=1001, reason="drill offline")
            except Exception:
                pass
        await go_line_end(bpage, "B-LINE:")
        await bpage.keyboard.insert_text(" B-UNSAVED-1")
        log("b_offline_edit", text="B-UNSAVED-1")
        await asyncio.sleep(2)
        at = await editor_text(apage)
        log("b_unsaved_not_on_server_view", visible_in_A="B-UNSAVED-1" in (at or ""))
        await B.observe("b-offline")
        await B.shot("02-b-offline")

        # "go" starts the deployer on the host. A keeps a compile (a 50-second
        # pause inside TeX) running until the old container is told to stop
        # (the docker "kill" event), however long Compose takes to get there
        # on a busy host, so a compile is certainly in flight at the stop.
        (WORK / "go").write_text(str(time.time()))
        log("deploy_requested")
        deadline = time.time() + 900
        events = WORK / "docker-events.txt"
        stop_mark = " kill %s " % os.environ["DRILL_APP"]
        while time.time() < deadline:
            if events.exists() and stop_mark in events.read_text():
                break
            if not await compiling(apage):
                try:
                    await apage.get_by_role("button", name=re.compile(r"^Recompile")).first.click(timeout=3000)
                    log("a_compile_clicked")
                except Exception as e:
                    log("a_compile_click_failed", error=str(e)[:120])
            await asyncio.sleep(0.3)
        T0 = time.time()
        log("stop_signal_seen", compiling=await apage.get_by_text("Compiling", exact=False).count() > 0)

        typed = []
        stop_typing = asyncio.Event()

        async def a_typing():
            await go_line_end(apage, "A-LINE:")
            n = 0
            while not stop_typing.is_set() and time.time() - T0 < 40:
                n += 1
                tok = f" t{n:03d}"
                before = await editor_text(apage)
                try:
                    if await apage.locator('.cm-content[contenteditable="true"]').count():
                        await apage.keyboard.insert_text(tok)
                        after = await editor_text(apage)
                        ok = after is not None and f"t{n:03d}" in after
                    else:
                        ok = False
                except Exception:
                    ok = False
                typed.append({"tok": tok.strip(), "t": round(time.time() - T0, 3), "accepted": ok})
                if not ok:
                    log("a_typing_refused", tok=tok.strip())
                    try:
                        if await apage.locator(".cm-content").count() == 0:
                            break
                    except Exception:
                        break
                await asyncio.sleep(0.3)
        typing_task = asyncio.ensure_future(a_typing())

        # Observe both users each second; B comes back online after the app is down.
        down_at = up_at = b_online_at = None
        a_ready_at = b_ready_at = None
        last_a_reload = None
        shot_i = 0
        while time.time() - T0 < 300:
            rel = time.time() - T0
            code, txt = status()
            if down_at is None and code in (0, 502, 503, 504):
                down_at = rel
                log("probe_down", http=code)
            if down_at is not None and up_at is None and code == 200 and "alive" in txt:
                up_at = rel
                log("probe_up", http=code, body=txt)
            if down_at is not None and b_online_at is None and rel - down_at > 3:
                B.offline = False
                await bctx.set_offline(False)
                b_online_at = rel
                log("b_online", during_outage=up_at is None)
            sa, sb = await A.observe(), await B.observe()
            shot_i += 1
            if rel < 150 and shot_i % 2 == 0:
                await A.shot(f"t{int(rel):03d}")
                await B.shot(f"t{int(rel):03d}")
            # A behaves like a user: on an error page, reload every 5 s.
            if sa["page"] != "editor" and rel > 8:
                if last_a_reload is None or rel - last_a_reload >= 5:
                    last_a_reload = rel
                    log("a_manual_reload", from_page=sa["page"])
                    try:
                        await apage.goto(purl, timeout=15000)
                    except Exception as e:
                        log("a_reload_error", error=str(e)[:120])
            if sa["page"] == "editor" and sa["editable"] and down_at is not None and a_ready_at is None and rel > 12:
                a_ready_at = rel
                stop_typing.set()
                log("a_editor_ready_again")
                await A.shot("10-a-recovered")
            if b_online_at is not None and up_at is not None and b_ready_at is None:
                bt = await editor_text(bpage)
                at = await editor_text(apage) if a_ready_at else None
                if sb["editable"] and at and "B-UNSAVED-1" in at:
                    b_ready_at = rel
                    log("b_edit_reached_a_after_recovery")
                    await B.shot("10-b-recovered")
            # B behaves like a user too: if it shows click-to-reconnect, click once it is up.
            if up_at is not None and b_ready_at is None and "Try now" in sb["notes"]:
                try:
                    await bpage.get_by_role("button", name=re.compile("Try now", re.I)).first.click(timeout=2000)
                    log("b_clicked_try_now")
                except Exception:
                    pass
            if a_ready_at and b_ready_at and rel > (up_at or 0) + 20:
                break
            await asyncio.sleep(1)
        stop_typing.set()
        await asyncio.gather(typing_task, return_exceptions=True)
        log("typed_tokens", typed=typed)
        log("timeline", down_at=down_at, up_at=up_at, b_online_at=b_online_at, a_ready_at=a_ready_at, b_ready_at=b_ready_at)

        # After recovery: like a user, A presses Recompile until a PDF comes back
        # (every 10 s, for up to 5 minutes), then B compiles once too.
        async def compile_until_pdf(S, label, limit=300):
            page = S.page
            started = time.time()
            attempt = 0
            while time.time() - started < limit:
                for _ in range(90):
                    if not await compiling(page):
                        break
                    await asyncio.sleep(2)
                attempt += 1
                before = len(S.compile_results)
                try:
                    await page.get_by_role("button", name=re.compile(r"^Recompile")).first.click(timeout=10000)
                except Exception as e:
                    log("recompile_click_failed", who=S.name, error=str(e)[:160])
                    await asyncio.sleep(10)
                    continue
                log("recompile_clicked", who=S.name, attempt=attempt)
                for _ in range(150):
                    if len(S.compile_results) > before and S.compile_results[-1][1] != "queued":
                        break
                    await asyncio.sleep(1)
                res = S.compile_results[-1] if len(S.compile_results) > before else ("none", "no response")
                log("recompile_result", who=S.name, attempt=attempt, http=res[0], status=res[1])
                await S.observe(label + "-attempt")
                if res[1] == "success":
                    await S.shot(label)
                    return attempt
                await asyncio.sleep(10)
            return None
        # A marks the document so later compiles skip the 50-second pause, and
        # waits for B to receive that edit through the new container.
        await go_line_end(apage, "A-LINE:")
        await apage.keyboard.insert_text(" RECOVERED")
        for _ in range(60):
            bt = await editor_text(bpage)
            if bt and "RECOVERED" in bt:
                break
            await asyncio.sleep(0.5)
        log("recovered_marker_acked", visible_in_B="RECOVERED" in (await editor_text(bpage) or ""))
        log("compile_recovery", who="A", attempts=await compile_until_pdf(A, "20-a-compiled"))
        log("compile_recovery", who="B", attempts=await compile_until_pdf(B, "20-b-compiled"))
        await A.shot("21-final")
        await B.shot("21-final")

        # Server copy: download the source ZIP once.
        resp = await actx.request.get(f"{URL}/Project/{project}/download/zip")
        (WORK / "final.zip").write_bytes(await resp.body())
        log("zip", http=resp.status, bytes=len(await resp.body()))
        a_final, b_final = await editor_text(apage), await editor_text(bpage)
        (WORK / "final-editors.json").write_text(json.dumps({"A": a_final, "B": b_final}))
        import io, zipfile
        main = zipfile.ZipFile(io.BytesIO(await resp.body())).read("main.tex").decode()
        saved = set(re.findall(r"t\d{3}", main))
        accepted = [x["tok"] for x in typed if x["accepted"]]
        log("final_check",
            zip_markers={m: m in main for m in ["A-ACKED-1", "B-ACKED-1", "B-UNSAVED-1"]},
            zip_marker_counts={m: main.count(m) for m in ["A-ACKED-1", "B-ACKED-1", "B-UNSAVED-1"]},
            tokens_accepted_in_editor=len(accepted), tokens_in_zip=len(saved),
            accepted_but_missing=[t for t in accepted if t not in saved],
            in_zip_not_accepted=sorted(saved - set(accepted)),
            last_accepted=accepted[-1] if accepted else None,
            editors_match_zip={"A": (a_final or "").count("B-UNSAVED-1") == main.count("B-UNSAVED-1"),
                               "B": (b_final or "").count("A-ACKED-1") == main.count("A-ACKED-1")})
        # PDF from the post-recovery compile.
        if A.last_pdf:
            pr = await actx.request.get(URL + A.last_pdf if A.last_pdf.startswith("/") else A.last_pdf)
            pdf = await pr.body()
            (WORK / "final.pdf").write_bytes(pdf)
            info = {"http": pr.status, "bytes": len(pdf), "magic": pdf[:5].decode(errors="replace")}
            try:
                from pypdf import PdfReader
                rd = PdfReader(io.BytesIO(pdf))
                txt = "".join(pg.extract_text() or "" for pg in rd.pages)
                info.update(pages=len(rd.pages), has_title="Deploy drill document" in txt,
                            has_a_marker="A-ACKED-1" in txt, has_b_unsaved="B-UNSAVED-1" in txt)
            except Exception as e:
                info["pdf_error"] = str(e)[:120]
            log("final_pdf", url_tail=A.last_pdf[-40:], **info)
        else:
            log("final_pdf", missing=True)
        await actx.close()
        await bctx.close()
        await browser.close()


if __name__ == "__main__":
    asyncio.run(setup() if sys.argv[1] == "setup" else run())
