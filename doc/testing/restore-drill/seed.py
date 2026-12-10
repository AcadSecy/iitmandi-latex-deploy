"""Make synthetic data on drill host A through the browser, as people would.

The owner uploads a project (LaTeX, a bibliography and a binary figure), edits
it, labels a history version, compiles, and turns on link sharing; a second
user joins by the read-only link. Then the owner makes one more edit and keeps
the editor open, so that edit is held by the document updater in Redis and not
yet in MongoDB. The script waits there for the backup (signal files in
/work/signal) and only then closes the editor.

Writes /work/evidence/seed.json (no credentials) and keeps the share link
token and the owner's browser session in /work/secrets.
"""
import hashlib
import io
import json
import os
import random
import re
import struct
import time
import zipfile
import zlib
from pathlib import Path

from playwright.sync_api import sync_playwright

BASE = os.environ["BASE"].rstrip("/")
EV = Path("/work/evidence")
SIG = Path("/work/signal")
SEC = Path("/work/secrets")
EV.mkdir(exist_ok=True)
SIG.mkdir(exist_ok=True)
USERS = dict(line.split(None, 1) for line in (SEC / "ldap-users.txt").read_text().splitlines() if line.strip())
USERS = {k: v.strip() for k, v in USERS.items()}
STAMP = time.strftime("%Y%m%dT%H%M%SZ", time.gmtime())
E1 = f"E1-{STAMP}"
E2 = f"E2-{STAMP}"
NAME = f"Restore drill {STAMP}"
out = {"stamp": STAMP, "project_name": NAME, "e1": E1, "e2": E2, "base": BASE}


def log(*a):
    print(time.strftime("%H:%M:%S"), *a, flush=True)


def png(w, h, seed):
    """Noise compresses badly, so this is a real ~180 KB binary file."""
    rnd = random.Random(seed)
    raw = b"".join(b"\x00" + rnd.randbytes(w * 3) for _ in range(h))

    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)

    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


FIGURE = png(300, 200, 114)
MAIN = r"""\documentclass{article}
\usepackage{graphicx}
\title{Restore drill}
\author{Synthetic data}
\begin{document}
\maketitle
\input{body}
\begin{figure}[h]
  \centering
  \includegraphics[width=0.5\linewidth]{figure.png}
  \caption{Synthetic figure for the restore drill.}
\end{figure}
See \cite{drill}.
\bibliographystyle{plain}
\bibliography{refs}
\end{document}
"""
BODY = f"Synthetic text written for the restore drill at {STAMP}.\n\n"
BIB = "@misc{drill,\n  title = {Restore drill reference},\n  author = {Drill, Synthetic},\n  year = {2026}\n}\n"


def project_zip():
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        z.writestr("main.tex", MAIN)
        z.writestr("body.tex", BODY)
        z.writestr("refs.bib", BIB)
        z.writestr("figure.png", FIGURE)
    return buf.getvalue()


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


def open_doc(page, pid, name):
    page.goto(f"{BASE}/project/{pid}")
    page.wait_for_selector(".cm-content", timeout=120000)
    page.get_by_role("treeitem", name=name).first.click()
    time.sleep(2)


def append(page, text):
    page.locator(".cm-content").click()
    page.keyboard.press("Control+End")
    page.keyboard.type(text, delay=15)
    time.sleep(5)  # let the document updater acknowledge the edit


with sync_playwright() as p:
    browser = p.chromium.launch()
    owner_ctx, owner = login(browser, "b00001", USERS["b00001"])
    log("owner logged in")
    token = csrf(owner)
    r = owner.request.post(BASE + "/project/new/upload", headers={"X-Csrf-Token": token},
                           multipart={"name": NAME, "qqfile": {"name": NAME + ".zip", "mimeType": "application/zip",
                                                              "buffer": project_zip()}})
    pid = r.json()["project_id"]
    out["project_id"] = pid
    out["figure_sha256"] = hashlib.sha256(FIGURE).hexdigest()
    out["figure_bytes"] = len(FIGURE)
    log("project uploaded", pid)

    open_doc(owner, pid, "body.tex")
    append(owner, f"Edit one, saved before the label ({E1}).\n\n")
    log("edit one typed")
    owner.goto(BASE + "/project")  # leave the editor: the document is written to MongoDB
    time.sleep(5)
    st, _ = api(owner, "POST", f"/project/{pid}/flush")
    log("history flush", st)
    st, updates = api(owner, "GET", f"/project/{pid}/updates?min_count=10")
    version = max(u["toV"] for u in updates["updates"])
    st, label = api(owner, "POST", f"/project/{pid}/labels", {"comment": "Before backup", "version": version})
    out["label_version"] = version
    out["label_status"] = st
    log("label", st, "version", version)

    st, res = api(owner, "POST", f"/project/{pid}/compile?auto_compile=false",
                  {"check": "silent", "draft": False, "incrementalCompilesEnabled": True, "stopOnFirstError": False})
    out["compile_on_a"] = res.get("status") if isinstance(res, dict) else st
    log("compile on A", out["compile_on_a"])

    st, _ = api(owner, "POST", f"/project/{pid}/settings/admin", {"publicAccessLevel": "tokenBased"})
    st, tokens = api(owner, "GET", f"/project/{pid}/tokens")
    (SEC / "share.json").write_text(json.dumps({"readOnly": tokens["readOnly"]}))
    out["link_sharing"] = st == 200 and bool(tokens.get("readOnly"))
    log("link sharing on", out["link_sharing"])

    collab_ctx, collab = login(browser, "b00002", USERS["b00002"])
    collab.goto(f"{BASE}/read/{tokens['readOnly']}")
    try:
        collab.get_by_role("button", name=re.compile("join project", re.I)).click(timeout=20000)
    except Exception:
        pass
    collab.wait_for_url(re.compile(rf"/project/{pid}"), timeout=60000)
    collab.wait_for_selector(".cm-content", timeout=120000)
    out["collaborator_joined_on_a"] = True
    log("b00002 joined by link")
    collab_ctx.close()

    open_doc(owner, pid, "body.tex")
    append(owner, f"Edit two, typed after the label and still in Redis at backup time ({E2}).\n")
    owner.screenshot(path=str(EV / "a-editor-before-backup.png"))
    owner_ctx.storage_state(path=str(SEC / "owner-session-a.json"))
    (EV / "seed.json").write_text(json.dumps(out, indent=2) + "\n")
    (SIG / "ready").write_text(pid)
    log("ready: editor open with edit two; waiting for the backup")
    deadline = time.time() + 1800
    while not (SIG / "backup-done").exists():
        if time.time() > deadline:
            raise SystemExit("no backup-done signal in 30 minutes")
        time.sleep(2)
    log("backup done; closing the editor")
    owner_ctx.close()
    browser.close()
