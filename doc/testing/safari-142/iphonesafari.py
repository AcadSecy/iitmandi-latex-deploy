"""The ten checks of #104 in Mobile Safari in Apple's iPhone simulator.

    appium --port 4723 &
    python3 iphonesafari.py http://127.0.0.1:8080 WORK-DIRECTORY OUTPUT-DIRECTORY DEVICE-ID

This is a simulator, not an iPhone: the same Mobile Safari and the same
on-screen keyboard, on a Mac's processor and without a finger. Every tap is a
touch on the simulated screen, and all text is typed by tapping the keys of the
on-screen keyboard. The page itself is only read, never changed, by script. The
project is made over plain HTTP before; opening it is the first check.
"""

import os
import re
import secrets
import sys
import time

from webdriver import Checks, Driver, DriverError, Portal, wait

base, work, out, device = sys.argv[1].rstrip("/"), sys.argv[2], sys.argv[3], sys.argv[4]
email, password = open(os.path.join(work, "account.txt")).read().split()
versions = open(os.path.join(work, "versions.txt")).read().split("\n")
# only small letters, so that it can be typed on one plane of the keyboard
mark = "".join(secrets.choice("bcdfghjkmnpqrstvwxz") for _ in range(6))

portal = Portal(base, email, password)
project = portal.new_project("Phone check")

d = Driver("http://127.0.0.1:4723", {
    "platformName": "iOS", "browserName": "Safari", "appium:automationName": "XCUITest", "appium:udid": device,
    "appium:connectHardwareKeyboard": False, "appium:forceSimulatorSoftwareKeyboardPresence": True,
    "appium:simulatorStartupTimeout": 300000,
    "appium:wdaLaunchTimeout": 1200000, "appium:wdaConnectionTimeout": 1200000, "appium:newCommandTimeout": 900,
    "appium:webviewConnectTimeout": 60000, "appium:safariInitialUrl": base + "/login"}, timeout=300, session_timeout=720)

context = None


def use(kind):
    """The page (for reading it) or the phone (for touching it)."""
    global context
    if context == kind:
        return
    if kind == "NATIVE_APP":
        d.call("POST", "/context", {"name": kind})
    else:
        def attach():
            pages = [c for c in d.call("GET", "/contexts") if c.startswith("WEBVIEW")]
            if not pages:
                return False
            d.call("POST", "/context", {"name": pages[-1]})
            return True
        wait("the page of Safari", attach, 90, 1)
    context = kind


def js(script, *args):
    use("PAGE")
    return d.js(script, *args)


def native(predicate, seconds=20):
    use("NATIVE_APP")
    return wait(predicate, lambda: d.all("-ios predicate string", predicate), seconds)


def tap_at(x, y):
    use("NATIVE_APP")
    d.js("mobile: tap", {"x": x, "y": y})


def tap(label, kind="Button", seconds=20):
    """Touch the middle of the thing with this label, where the screen shows it."""
    found = native(f"type == 'XCUIElementType{kind}' AND label ==[c] '{label}' AND visible == 1", seconds)[-1]
    r = found.rect()
    tap_at(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)


def source():
    return js("const e = document.querySelector('.cm-content'); return e && e.cmView ? e.cmView.view.state.doc.toString() : null")


def keyboard_shown():
    use("NATIVE_APP")
    return bool(d.all("class name", "XCUIElementTypeKeyboard"))


def wait_keyboard(shown=True):
    wait("the keyboard " + ("on" if shown else "off") + " the screen", lambda: keyboard_shown() == shown, 20)
    time.sleep(1)


planes = {}


def plane(again=False):
    """Where the keys of the keyboard are now, by what they type."""
    use("NATIVE_APP")
    turned = d.call("GET", "/orientation")
    found = {}
    for key in d.all("-ios class chain", "**/XCUIElementTypeKeyboard/**/XCUIElementTypeKey") + d.all("-ios class chain", "**/XCUIElementTypeKeyboard/**/XCUIElementTypeButton"):
        r = key.rect()
        found[key.attribute("name")] = (r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    planes[turned] = found
    return found


def press(name, *others):
    found = planes.get(d.call("GET", "/orientation")) or plane()
    for n in (name, *others):
        if n in found:
            return tap_at(*found[n])
    found = plane()
    for n in (name, *others):
        if n in found:
            return tap_at(*found[n])
    raise AssertionError(f"no key {name} on the keyboard: {sorted(k for k in found if k)}")


def type_on_keyboard(text):
    for c in text:
        if c == "\n":
            press("Return", "return")
        elif c == " ":
            press("space")
        else:
            press(c, c.upper())
        time.sleep(0.15)
    time.sleep(1)


def place(words, at="end"):
    """Where on the screen the page shows these words (in points), after bringing them into view as a reader would see them."""
    r = js("""
      const line = [...document.querySelectorAll('.cm-line')].find(l => l.textContent.includes(arguments[0]))
      if (!line) return null
      const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT), range = document.createRange()
      let node, left = line.textContent.indexOf(arguments[0]), start
      while ((node = walk.nextNode())) { if (left < node.length) { start = [node, left]; break } left -= node.length }
      range.setStart(...start); range.setEnd(start[0], Math.min(start[0].length, start[1] + arguments[0].length))
      const b = range.getBoundingClientRect(), v = visualViewport
      return [b.left - v.offsetLeft, b.top - v.offsetTop, b.width, b.height, v.width, v.height]""", words)
    assert r, f"the editor does not show “{words}”"
    use("NATIVE_APP")
    page = d.all("class name", "XCUIElementTypeWebView")[0].rect()
    top = web_top(page)
    x = {"end": r[0] + r[2] - 1, "middle": r[0] + r[2] / 2}[at]
    return page["x"] + x, top + r[1] + r[3] / 2


def web_top(page):
    """The top of the page on the screen: Safari may lay it out below the status bar."""
    known = js("""const b = [...document.querySelectorAll('.mobile-pane-tabs button')].find(b => b.innerText.trim() === 'Code').getBoundingClientRect()
      return b.top - visualViewport.offsetTop + b.height / 2""")
    r = native("type == 'XCUIElementTypeButton' AND label == 'Code'")[-1].rect()
    return r["y"] + r["height"] / 2 - known


def caret_in_view():
    """The caret is inside the part of the page that the keyboard leaves free."""
    r = js("""
      const s = getSelection(); if (!s.rangeCount) return null
      const view = document.querySelector('.cm-content').cmView.view, c = view.coordsAtPos(view.state.selection.main.head), v = visualViewport
      const box = view.scrollDOM.getBoundingClientRect()
      return [c.top - v.offsetTop, c.bottom - v.offsetTop, v.height, box.top - v.offsetTop, box.bottom - v.offsetTop]""")
    ok = r and r[0] >= max(0, r[3]) - 2 and r[1] <= r[2] + 2
    return ok, r


def save_page():
    use("NATIVE_APP")
    with open(os.path.join(out, f"native-{checks.shots:02d}.xml"), "w") as f:
        f.write(d.call("GET", "/source"))


def shoot(path):
    use("NATIVE_APP")
    d.shot(path)


checks = Checks(out, shoot)


def sign_in():
    use("PAGE")
    d.go(base + "/login")
    wait("the sign-in form", lambda: js("return !!document.querySelector('#email')"), 60)
    # Not one of the ten checks: the address and password go in by WebDriver
    d.all("css selector", "#email")[0].type(email)
    d.all("css selector", "#password")[0].type(password)
    d.all("css selector", "form[name=loginForm] button[type=submit]")[0].click()
    wait("the project list", lambda: js("return location.pathname") == "/project", 60)
    wait("the project in the list", lambda: js("return document.body.innerText.includes('Phone check')"), 60)
    return js("return navigator.userAgent")


def open_project():
    tap("Phone check", "Link")
    text = wait("the editor with the text", source, 120)
    assert "\\section{Introduction}" in text
    size = js("return [innerWidth, innerHeight, document.documentElement.scrollWidth]")
    assert size[2] <= size[0] + 1, f"the page is wider than the screen: {size}"
    assert js("return !!document.querySelector('.mobile-pane-switcher')"), "not the phone layout"
    return f"tapped in the list; phone layout, page {size[0]} x {size[1]}, no scrolling sideways"


def open_keyboard():
    assert not keyboard_shown(), "the keyboard was already open"
    full = js("return visualViewport.height")
    tap_at(*place("Introduction", "middle"))
    wait_keyboard()
    left = js("return visualViewport.height")
    ok, seen = caret_in_view()
    assert ok, f"the caret is not in view: {seen}"
    keys = plane()
    save_page()
    return f"tap in the text opens it ({len(keys)} keys); the page keeps {left:.0f} of {full:.0f} points and the caret is in view"


def select_and_replace():
    x, y = place("Introduction", "middle")
    use("NATIVE_APP")
    d.js("mobile: doubleTap", {"x": x, "y": y})
    time.sleep(1.5)
    chosen = js("return getSelection().toString()")
    checks.shot("selected")
    assert chosen.strip() == "Introduction", f"a double tap selected “{chosen}”"
    type_on_keyboard("start")
    text = source()
    assert "Introduction" not in text and re.search(r"\\section\{[Ss]tart\}", text), "not replaced: " + text[-200:]
    return "double tap selects the word, typing replaces it: " + re.search(r"\\section\{\w+\}", text).group(0)


def several_lines():
    tap_at(*line_end("\\section{"))
    time.sleep(1)
    type_on_keyboard(f"\n{mark} one\ntwo\nthree")
    text = source()
    want = f"\n{mark} one\ntwo\nthree\n"
    assert want in text.lower(), "the text is not what was typed: " + repr(text[-300:])
    ok, seen = caret_in_view()
    assert ok, f"the caret is not in view after typing: {seen}"
    return "three lines typed key by key, all there; the caret stays in view"


def line_end(start):
    r = js("""const l = [...document.querySelectorAll('.cm-line')].find(l => l.textContent.startsWith(arguments[0])), b = l.getBoundingClientRect(), v = visualViewport
      return [b.right - v.offsetLeft - 12, b.top - v.offsetTop + b.height / 2]""", start)
    use("NATIVE_APP")
    page = d.all("class name", "XCUIElementTypeWebView")[0].rect()
    return page["x"] + r[0], web_top(page) + r[1]


def saved_with_keyboard():
    assert keyboard_shown(), "the keyboard is closed"
    started = time.time()
    wait("the lines on the server", lambda: portal.source(project) == source(), 40, 1)
    assert mark in portal.source(project).lower()
    assert keyboard_shown(), "the keyboard closed meanwhile"
    return f"the server has the same text after {time.time() - started:.0f} s, with the keyboard open"


def panes():
    before = source()
    tap("PDF")
    wait("the PDF pane", lambda: js("return document.querySelector('[data-mobile-pane]').dataset.mobilePane") == "pdf")
    time.sleep(2)
    checks.shot("pdf-pane")
    tap("Code")
    wait("the Code pane", lambda: js("return document.querySelector('[data-mobile-pane]').dataset.mobilePane") == "code")
    assert source() == before, "the text changed"
    return "one tap each way, the text is the same"


def keyboard_again():
    if not keyboard_shown():
        tap_at(*line_end("three" if "\nthree" in source() else "Three"))
        wait_keyboard()
    save_page()
    use("NATIVE_APP")
    found = d.all("-ios predicate string", "type == 'XCUIElementTypeButton' AND label IN {'Done', 'done', 'Close', 'Hide keyboard'} AND visible == 1")
    assert found, "no button that closes the keyboard"
    r = found[-1].rect()
    tap_at(r["x"] + r["width"] / 2, r["y"] + r["height"] / 2)
    wait_keyboard(False)
    checks.shot("keyboard-closed")
    tap_at(*line_end("three" if "\nthree" in source() else "Three"))
    wait_keyboard()
    type_on_keyboard(" four")
    assert "three four\n" in source().lower(), "not typed after the keyboard came back: " + repr(source()[-200:])
    return "closed with its own button, opened again by a tap, and typing goes on"


def reload():
    before = source()
    wait("the text on the server", lambda: portal.source(project) == before, 40, 1)
    use("PAGE")
    d.call("POST", "/refresh", {})
    after = wait("the editor after the reload", source, 120)
    assert after == before, "another text after the reload"
    return "the same text after the reload"


def recompile():
    wait("the end of the first compile", lambda: js("return !!document.querySelector('.mobile-pane-compile-button:not(.mobile-pane-stop-button)')"), 180)
    tap("Recompile")
    time.sleep(1)
    wait("the end of the compile", lambda: js("return !!document.querySelector('.mobile-pane-compile-button:not(.mobile-pane-stop-button)')"), 180)
    assert not js("return !!document.querySelector('.mobile-pane-compile-alert')"), "the compile reported an error"
    tap("PDF")
    wait("the typed lines in the PDF", lambda: mark in js(
        "return [...document.querySelectorAll('.textLayer')].map(e => e.textContent).join(' ')").lower(), 120)
    size = wait("a drawn page inside the screen", lambda: js("""
      const c = [...document.querySelectorAll('.pdf-viewer canvas, .pdfViewer canvas')].find(c => c.width > 100), b = c && c.getBoundingClientRect()
      if (!c) return null
      const p = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let dark = 0
      for (let i = 0; i < p.length; i += 4) if (p[i] + p[i + 1] + p[i + 2] < 300 && p[i + 3] > 200) dark++
      return dark > 100 ? [Math.round(b.width), Math.round(b.height), innerWidth] : null"""), 60)
    assert size[0] <= size[2] + 1, f"the page is wider than the screen: {size}"
    return f"compiled, the page is drawn {size[0]} points wide on a screen of {size[2]}, and the typed line is in it"


def landscape():
    tap("Code")
    use("NATIVE_APP")
    d.call("POST", "/orientation", {"orientation": "LANDSCAPE"})
    time.sleep(3)
    size = js("return [innerWidth, innerHeight, document.documentElement.scrollWidth, !!document.querySelector('.mobile-pane-switcher')]")
    checks.shot("landscape")
    assert size[0] > size[1] and size[2] <= size[0] + 1 and size[3], f"layout: {size}"
    tap_at(*line_end("two" if "\ntwo" in source() else "Two"))
    wait_keyboard()
    plane()
    type_on_keyboard(" side")
    checks.shot("landscape-keyboard")
    text = source()
    assert "two side\n" in text.lower(), "not typed: " + repr(text[-200:])
    left = js("return [visualViewport.height, document.querySelector('.cm-scroller').getBoundingClientRect().height]")
    ok, seen = caret_in_view()
    wait("the text on the server", lambda: portal.source(project) == text, 40, 1)
    assert ok, f"the caret is not in view: {seen}, page {left}"
    return f"page {size[0]} x {size[1]}, phone layout, typing works and is saved; with the keyboard open {left[0]:.0f} points are left for the page"


steps = [("Open project", open_project), ("On-screen keyboard", open_keyboard), ("Select and replace text", select_and_replace),
         ("Type several lines", several_lines), ("Save with the keyboard open", saved_with_keyboard), ("Code, PDF, Code", panes),
         ("Close and reopen the keyboard", keyboard_again), ("Reload keeps the text", reload), ("Recompile and see the PDF", recompile),
         ("Landscape", landscape)]
ready = checks.step("(before) Sign in", sign_in)
for name, run in steps if ready else []:
    if not checks.step(name, run):
        try:
            save_page()
        except (DriverError, OSError) as e:
            print("     no page source:", e, flush=True)
        if run is open_project:
            break
about = {"title": "Editing with the on-screen keyboard in Mobile Safari, iPhone simulator (not a real iPhone)",
         **dict(v.split(": ", 1) for v in versions if ": " in v and not v.startswith("Safari")),
         "Simulator": f"{d.capabilities.get('deviceName')}, iOS {d.capabilities.get('platformVersion')}",
         "Browser": js("return navigator.userAgent"), "Steps run": f"{len(checks.steps) - 1} of {len(steps)}"}
code = checks.finish(about)
d.quit()
sys.exit(code or len(checks.steps) != len(steps) + 1)
