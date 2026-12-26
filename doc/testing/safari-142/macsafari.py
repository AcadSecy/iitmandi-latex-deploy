"""The nine release steps of #142 in real Safari on macOS.

    safaridriver -p 4444 &
    python3 macsafari.py http://127.0.0.1:8080 WORK-DIRECTORY OUTPUT-DIRECTORY

WORK-DIRECTORY is the one start-portal.sh filled. Clicks and keys go through
Apple's own WebDriver. What the server stored is read over plain HTTP with the
same account, and the text of the downloaded PDF with macOS's own PDF reader.
"""

import glob
import os
import secrets
import subprocess
import sys
import time

from webdriver import ELEMENT, Checks, Driver, DriverError, Element, Portal, wait

base, work, out = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3]
email, password = open(os.path.join(work, "account.txt")).read().split()
versions = open(os.path.join(work, "versions.txt")).read().split("\n")
mark = "Safari" + secrets.token_hex(4)
downloads = os.path.expanduser("~/Downloads")
project = None

try:
    d = Driver("http://127.0.0.1:4444", {"browserName": "safari"}, session_timeout=180)
except (DriverError, OSError) as e:
    print(f"FAIL session: {type(e).__name__}: {e}", flush=True)
    sys.exit(3)
d.call("POST", "/window/rect", {"x": 0, "y": 0, "width": 1440, "height": 860})
d.call("POST", "/timeouts", {"pageLoad": 90000, "script": 30000, "implicit": 0})


def screen(path):
    """The page through WebDriver, and the whole screen as a person sees it."""
    d.shot(path)
    subprocess.run(["screencapture", "-x", path.replace(".png", "-screen.png")], timeout=30)


VISIBLE = """
const [selector, text, exact] = arguments
return [...document.querySelectorAll(selector)].find(e => {
  const r = e.getBoundingClientRect(), s = getComputedStyle(e)
  if (!r.width || !r.height || s.visibility === 'hidden') return false
  const label = (e.getAttribute('aria-label') || '') + '\\n' + e.innerText
  return !text || label.split('\\n').some(l => exact ? l.trim().toLowerCase() === text.toLowerCase() : l.toLowerCase().includes(text.toLowerCase()))
}) || null"""


def seen(selector, text="", exact=True):
    found = d.js(VISIBLE, selector, text, exact)
    return Element(d, found[ELEMENT]) if found else None


def click(selector, text="", exact=True, seconds=30):
    wait(f"{text or selector}", lambda: seen(selector, text, exact), seconds)
    # it may be drawn again between the look and the click
    for left in (2, 1, 0):
        try:
            return seen(selector, text, exact).click()
        except (DriverError, AttributeError):
            if not left:
                raise
            time.sleep(0.7)


def source():
    return d.js("const e = document.querySelector('.cm-content'); return e && e.cmView ? e.cmView.view.state.doc.toString() : null")


def pdf_text():
    return d.js("return [...document.querySelectorAll('.pdf-viewer .textLayer, .pdfViewer .textLayer')].map(e => e.textContent).join('\\n')")


def keys(*pressed):
    """Press keys together, for example Command and End."""
    d.actions({"type": "key", "id": "k", "actions": [{"type": "keyDown", "value": k} for k in pressed]
               + [{"type": "keyUp", "value": k} for k in reversed(pressed)]})


def open_editor(path):
    d.go(base + path)
    wait("the editor with the text", lambda: source(), 90)


def sign_in():
    d.go(base + "/login")
    wait("the sign-in form", lambda: seen("#email")).type(email)
    seen("#password").type(password)
    click("form[name=loginForm] button[type=submit]")
    wait("the project list", lambda: d.address().rstrip("/").endswith("/project"), 60)
    wait("a button for a new project", lambda: seen("button", "Create a new project", False) or seen("button", "New project"), 60)
    return d.address().replace(base, "")


def create():
    global project
    click("button", "Create a new project", False) if seen("button", "Create a new project", False) else click("button", "New project")
    click("[role=menuitem], .dropdown-item", "Blank project")
    wait("the name field", lambda: seen(".modal input[type=text]")).type("Safari check")
    click(".modal button", "Create")
    wait("the address of the project", lambda: "/project/" in d.address(), 60)
    project = d.address().split("/project/")[1][:24]
    text = wait("the editor with the text", lambda: source(), 90)
    assert "\\section{Introduction}" in text, "the new project has no main.tex from the template"
    return "blank project made in the dialog and opened"


def edit():
    before = source()
    line = d.js("return [...document.querySelectorAll('.cm-line')].find(l => l.textContent.includes('Introduction'))")
    Element(d, line[ELEMENT]).click()
    keys("\ue03d", "\ue014")  # Command and Right: the end of the line
    content = seen(".cm-content")
    content.type("\ue007Typed in " + mark + ", and saved.")
    time.sleep(1)
    after = source()
    assert after == before.replace("\\section{Introduction}", "\\section{Introduction}\nTyped in " + mark + ", and saved."), "the text in the editor is not what was typed: " + after[-300:]
    return "one line typed under the first section"


def save_and_reload():
    portal = Portal(base, email, password)
    started = time.time()
    wait("the typed line on the server", lambda: mark in portal.source(project), 40, 1)
    saved = time.time() - started
    d.call("POST", "/refresh", {})
    text = wait("the editor after the reload", lambda: source(), 90)
    assert text.count(mark) == 1, f"after the reload the line is there {text.count(mark)} times"
    assert text == portal.source(project), "the editor and the server have different texts"
    return f"on the server within {saved:.0f} s, once in the editor after the reload"


def compile_it():
    wait("the end of the first compile", lambda: seen("button.compile-button", "Recompile", False), 180)
    d.js("performance.clearResourceTimings()")
    started = time.time()
    click("button.compile-button", "Recompile", False)
    answer = wait("the answer of the compile", lambda: d.js(
        "return performance.getEntriesByType('resource').some(e => /\\/compile\\?/.test(e.name) && e.responseEnd > 0)"), 180)
    wait("the end of the compile", lambda: seen("button.compile-button", "Recompile", False), 60)
    assert answer and not seen(".pdf-preview .alert-danger, .pdf-error-state"), "the compile reported an error"
    return f"Recompile answered after {time.time() - started:.0f} s"


def preview():
    wait("the typed line in the PDF", lambda: mark in pdf_text(), 120)
    drawn = wait("a drawn page", lambda: d.js("""
      const c = [...document.querySelectorAll('.pdf-viewer canvas, .pdfViewer canvas')].find(c => c.width > 200 && c.getBoundingClientRect().width > 100)
      if (!c) return null
      const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let dark = 0
      for (let i = 0; i < p.length; i += 4) if (p[i] + p[i + 1] + p[i + 2] < 300 && p[i + 3] > 200) dark++
      return dark > 200 ? [c.width, c.height, dark] : null"""), 60)
    return f"page drawn at {drawn[0]} x {drawn[1]}, and the typed line is in it"


def download():
    before = set(glob.glob(downloads + "/*"))
    click("a", "Download PDF")

    def arrived():
        new = [f for f in set(glob.glob(downloads + "/*")) - before if not f.endswith(".download")]
        return new[0] if new else None
    try:
        path = wait("the file in Downloads", arrived, 25)
    except AssertionError:
        screen(os.path.join(out, "download-waiting.png"))
        print("     windows:", d.call("GET", "/window/handles"), d.address(), os.listdir(downloads), flush=True)
        raise
    time.sleep(1)
    data = open(path, "rb").read()
    assert data.startswith(b"%PDF"), f"{os.path.basename(path)} is not a PDF"
    script = ("ObjC.import('PDFKit'); function run(a) { const p = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(a[0])); "
              "return p.pageCount + ' ' + ObjC.unwrap(p.string) }")
    text = subprocess.run(["osascript", "-l", "JavaScript", "-e", script, path], capture_output=True, text=True, timeout=60)
    assert mark in text.stdout, f"the typed line is not in the file: {text.stdout[:200]} {text.stderr[:200]}"
    return f"{os.path.basename(path)}, {len(data) // 1024} KB, {text.stdout.split()[0]} page, with the typed line"


def sign_out():
    click("a.ide-redesign-toolbar-home-link")
    wait("the project list", lambda: d.address().rstrip("/").endswith("/project"), 60)
    wait("the project in the list", lambda: seen("a", "Safari check"), 60)
    click(".ds-nav-dropdown button", "Account", False)
    click("button[type=submit]", "Log out", False)
    wait("the page after signing out", lambda: not d.address().rstrip("/").endswith("/project"), 60)
    return "Account, Log out; then " + (d.address().replace(base, "") or "/")


def refused():
    d.go(f"{base}/project/{project}")
    wait("the sign-in page", lambda: "/login" in d.address() and seen("#password"), 60)
    assert not source() and mark not in d.js("return document.body.innerText"), "the text of the project is still shown"
    return "its address leads to the sign-in page"


checks = Checks(out, screen)
steps = [("Sign in", sign_in), ("Create and open a project", create), ("Edit", edit), ("Save, and the text is there after a reload", save_and_reload),
         ("Compile", compile_it), ("PDF preview shows", preview), ("PDF download", download), ("Sign out", sign_out),
         ("Project refused after signing out", refused)]
for name, run in steps:
    if not checks.step(name, run) and run in (sign_in, create):
        break
about = {"title": "Release steps in Safari on macOS", **dict(v.split(": ", 1) for v in versions if ": " in v),
         "Browser in the session": f"{d.capabilities.get('browserName')} {d.capabilities.get('browserVersion')}, {d.js('return navigator.userAgent')}",
         "Window": "{} x {}".format(*d.js("return [innerWidth, innerHeight]"))}
about["Steps run"] = f"{len(checks.steps)} of {len(steps)}"
code = checks.finish(about)
d.quit()
sys.exit(code or len(checks.steps) != len(steps))
