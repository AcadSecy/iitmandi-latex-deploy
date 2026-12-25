"""Check the restored platform on drill host B through the browser.

Owner: is the session from host A still valid; fresh login; project list;
editor shows both edits (edit two was only in Redis at backup time); history
shows the label; compile and PDF; the downloaded zip has the same figure bytes.
Collaborator who joined by link before the backup still has the project; a
user who opens the share link for the first time after the restore gets in.
Writes /work/evidence/verify.json and b-*.png; OUT=NAME in the environment
writes NAME.json and NAME-*.png instead, to keep a second run apart.
"""
import hashlib
import io
import json
import os
import re
import time
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"].rstrip("/")
EV = Path("/work/evidence")
SEC = Path("/work/secrets")
OUT = os.environ.get("OUT")
RESULT = f"{OUT}.json" if OUT else "verify.json"
SHOT = OUT or "b"
seed = json.loads((EV / "seed.json").read_text())
USERS = {k: v.strip() for k, v in (line.split(None, 1) for line in (SEC / "ldap-users.txt").read_text().splitlines() if line.strip())}
TOKEN = json.loads((SEC / "share.json").read_text())["readOnly"]
PID = seed["project_id"]
res = {"base": BASE, "project_id": PID, "started": time.time()}
T0 = time.time()


def log(*a):
    print(time.strftime("%H:%M:%S"), f"+{time.time() - T0:5.1f}s", *a, flush=True)


def check(name, ok, detail=""):
    res.setdefault("checks", []).append({"check": name, "ok": bool(ok), "detail": detail})
    log("ok  " if ok else "FAIL", name, detail)


def login(browser, user, pw):
    ctx = browser.new_context(viewport={"width": 1400, "height": 900})
    page = ctx.new_page()
    page.goto(BASE + "/login")
    page.fill("#email", user)
    page.fill("#password", pw)
    page.click("button[type=submit]")
    page.wait_for_url(re.compile(r"/project/?(\?.*)?$"), timeout=60000)
    return ctx, page


def csrf(page):
    return page.locator('meta[name="ol-csrfToken"]').get_attribute("content")


def api(page, method, path, data=None):
    headers = {"X-Csrf-Token": csrf(page), "Accept": "application/json"}
    r = page.request.fetch(BASE + path, method=method, headers=headers, data=data, timeout=600000)
    return r.status, (r.json() if "json" in (r.headers.get("content-type") or "") else r.body())


with sync_playwright() as p:
    browser = p.chromium.launch()

    # Session cookie saved on host A, presented to host B
    ctx = browser.new_context(storage_state=str(SEC / "owner-session-a.json"))
    page = ctx.new_page()
    page.goto(BASE + "/project")
    kept = "/login" not in page.url
    res["session_from_a_still_valid"] = kept
    log("session from host A", "still valid" if kept else "not valid: login page")
    ctx.close()

    owner_ctx, owner = login(browser, "b00001", USERS["b00001"])
    check("owner b00001 logs in (LDAP)", True)
    link = owner.locator(f'a[href="/project/{PID}"]').first
    link.wait_for(timeout=30000)
    res["project_name_in_list"] = link.inner_text().strip()
    owner.screenshot(path=str(EV / f"{SHOT}-1-project-list.png"))
    check("restored project is in the owner's list", True, res["project_name_in_list"])

    owner.goto(f"{BASE}/project/{PID}")
    owner.wait_for_selector(".cm-content", timeout=120000)
    owner.get_by_role("treeitem", name="body.tex").first.click()
    owner.wait_for_function("t => document.querySelector('.cm-content').innerText.includes(t)",
                            arg=seed["e1"], timeout=30000)
    res["editor_open_s"] = round(time.time() - T0, 1)
    text = owner.locator(".cm-content").inner_text()
    check("edit one (in MongoDB at backup time) is in the editor", seed["e1"] in text)
    check("edit two (only in Redis at backup time) is in the editor", seed["e2"] in text)
    owner.screenshot(path=str(EV / f"{SHOT}-2-editor.png"))

    st, labels = api(owner, "GET", f"/project/{PID}/labels")
    check("history label restored", st == 200 and any(l.get("comment") == "Before backup" for l in labels),
          f"{len(labels) if isinstance(labels, list) else st} label(s)")
    st, updates = api(owner, "GET", f"/project/{PID}/updates?min_count=20")
    ups = updates.get("updates", []) if isinstance(updates, dict) else []
    res["history_updates"] = len(ups)
    res["history_latest_version"] = max((u["toV"] for u in ups), default=None)
    check("history has versions after the label (edit two reached history)",
          res["history_latest_version"] is not None and res["history_latest_version"] > seed["label_version"],
          f"{len(ups)} updates, latest v{res['history_latest_version']}, label v{seed['label_version']}")

    owner.get_by_role("button", name=re.compile(r"^History$", re.I)).first.click()
    owner.get_by_text("Before backup").first.wait_for(timeout=60000)
    time.sleep(3)
    owner.screenshot(path=str(EV / f"{SHOT}-3-history.png"))
    check("history panel shows the label", True)

    owner.goto(f"{BASE}/project/{PID}")
    owner.wait_for_selector(".cm-content", timeout=120000)
    owner.get_by_role("button", name=re.compile(r"Recompile", re.I)).first.click()
    owner.wait_for_selector(".pdfjs-viewer-inner .page canvas, .pdf-viewer canvas", timeout=300000)
    time.sleep(4)
    owner.screenshot(path=str(EV / f"{SHOT}-4-compiled.png"))
    st, out = api(owner, "POST", f"/project/{PID}/compile?auto_compile=false",
                  {"check": "silent", "draft": False, "incrementalCompilesEnabled": True, "stopOnFirstError": False})
    pdf = next((f for f in out.get("outputFiles", []) if f.get("path") == "output.pdf"), None) if isinstance(out, dict) else None
    r = owner.request.get(BASE + pdf["url"]) if pdf else None
    check("compile succeeds and the PDF downloads", bool(r and r.ok and r.body()[:4] == b"%PDF"),
          f"status {out.get('status') if isinstance(out, dict) else st}, {len(r.body()) if r else 0} bytes")

    r = owner.request.get(f"{BASE}/project/{PID}/download/zip")
    z = zipfile.ZipFile(io.BytesIO(r.body()))
    fig = hashlib.sha256(z.read("figure.png")).hexdigest()
    body = z.read("body.tex").decode()
    check("figure.png in the downloaded zip has the uploaded bytes", fig == seed["figure_sha256"], fig[:16])
    check("body.tex in the downloaded zip has both edits", seed["e1"] in body and seed["e2"] in body)
    owner_ctx.close()

    c_ctx, collab = login(browser, "b00002", USERS["b00002"])
    collab.locator(f'a[href="/project/{PID}"]').first.wait_for(timeout=30000)
    collab.screenshot(path=str(EV / f"{SHOT}-5-collaborator-list.png"))
    check("b00002, who joined by link on host A, still has the project", True)
    collab.goto(f"{BASE}/project/{PID}")
    collab.wait_for_selector(".cm-content", timeout=120000)
    check("b00002 opens it", True)
    c_ctx.close()

    n_ctx, newcomer = login(browser, "b00003", USERS["b00003"])
    newcomer.goto(f"{BASE}/read/{TOKEN}")
    try:
        newcomer.get_by_role("button", name=re.compile("join project", re.I)).click(timeout=20000)
    except Exception:
        pass
    newcomer.wait_for_url(re.compile(rf"/project/{PID}"), timeout=60000)
    newcomer.wait_for_selector(".cm-content", timeout=120000)
    time.sleep(3)
    newcomer.screenshot(path=str(EV / f"{SHOT}-6-share-link.png"))
    check("b00003 opens the share link made on host A for the first time", True)
    n_ctx.close()
    browser.close()

res["finished"] = time.time()
res["all_ok"] = all(c["ok"] for c in res["checks"])
(EV / RESULT).write_text(json.dumps(res, indent=2) + "\n")
log("all ok" if res["all_ok"] else "SOME CHECKS FAILED")
raise SystemExit(0 if res["all_ok"] else 1)
