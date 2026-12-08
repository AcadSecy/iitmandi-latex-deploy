"""Post-merge check of the Visual table cell fix (#65) for issue #44.

Drives the editor headless against the disposable stack and checks the saved
source (project zip) after every step. Usage: check44.py OUTDIR desktop|phone
"""
import io
import os
import json
import re
import sys
import time
import traceback
import zipfile
from urllib.parse import urlparse

from playwright.sync_api import sync_playwright
from pypdf import PdfReader

BASE = 'http://127.0.0.1:18044'
OUT = sys.argv[1]
MODE = sys.argv[2]
BASE_MODE = MODE.split('-')[0]
VIEWPORT = {'desktop': (1280, 800), 'phone': (390, 844)}[BASE_MODE]
# -dark runs with the browser in dark colour scheme; new accounts follow the
# system theme, so the editor renders dark.
DARK = MODE.endswith('-dark')
VIDEO = os.environ.get('A44_VIDEO') == '1'

with open('/work/private/creds') as f:
    USER, PASSWORD = f.read().split('\n')[:2]
with open('/work/scripts/main.tex', 'rb') as f:
    FIXTURE = f.read()

results = []
shot_no = [0]


def check(name, ok, detail=''):
    results.append({'check': name, 'ok': bool(ok), 'detail': detail})
    print(('PASS' if ok else 'FAIL') + f' [{MODE}] {name}: {detail}', flush=True)
    return ok


def note(name, detail):
    results.append({'check': name, 'ok': None, 'detail': detail})
    print(f'NOTE [{MODE}] {name}: {detail}', flush=True)


def shot(page, name, full=False):
    shot_no[0] += 1
    path = f'{OUT}/{MODE}-{shot_no[0]:02d}-{name}.png'
    page.screenshot(path=path, full_page=full)
    return path


def expected_after(*steps):
    src = FIXTURE.decode()
    for old, new in steps:
        assert src.count(old) == 1, old
        src = src.replace(old, new)
    return src.encode()


# The table editor replaces a cell's whole source range, which includes the
# space before the next &, with the trimmed cell text (upstream write path,
# not changed by #65). So an edited cell loses that one space.
E1 = ('    alpha & first', '    a\\&\\&b\\%\\%c& first')
E2 = ('gamma & plain & 3', 'gamma & x\\&y\\%z\\&w& 3')
E3 = ('    left & right', '    a\\&c\\%b& right')
# Open-box paste of a pasted row separator next to &: the filter drops \\ and
# escapes the &, so x\\&y is saved as x\&y (before #65 it became x&y).
E4 = ('    One & Two', '    x\\&y& Two')
# First keystrokes on a selected, not yet edited cell: & then %.
E5 = ('    beta & \\keep', '    \\&\\%& \\keep')


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, channel='chromium')
        extra = {}
        if VIDEO:
            extra = {'record_video_dir': f'{OUT}/video-{MODE}',
                     'record_video_size': {'width': VIEWPORT[0], 'height': VIEWPORT[1]}}
        ctx = browser.new_context(
            viewport={'width': VIEWPORT[0], 'height': VIEWPORT[1]},
            device_scale_factor=2 if BASE_MODE == 'phone' else 1,
            color_scheme='dark' if DARK else 'light',
            **extra,
        )
        ctx.grant_permissions(['clipboard-read', 'clipboard-write'], origin=BASE)
        page = ctx.new_page()
        console_errors = []
        page.on('console', lambda m: console_errors.append(m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: console_errors.append('pageerror: ' + str(e)))
        try:
            run(page)
        except Exception:
            tb = traceback.format_exc()
            check('script completed', False, tb[-1500:])
            try:
                shot(page, 'error')
            except Exception:
                pass
        note('console errors', json.dumps(console_errors[-15:]))
        video = page.video
        ctx.close()
        if video:
            os.replace(video.path(), f'{OUT}/{MODE}-recording.webm')
        browser.close()
    with open(f'{OUT}/results-{MODE}.json', 'w') as f:
        json.dump(results, f, indent=1)


def saved_source(page, pid):
    r = page.request.get(f'{BASE}/Project/{pid}/download/zip')
    assert r.ok, r.status
    z = zipfile.ZipFile(io.BytesIO(r.body()))
    return z.read('main.tex')


DOC = {}


def server_source(page, pid):
    # Current server copy of main.tex (document-updater); not rate limited
    r = page.request.get(f'{BASE}/Project/{pid}/doc/{DOC["id"]}/download')
    assert r.ok, r.status
    return r.body()


def wait_saved(page, pid, want, timeout=25):
    t0 = time.time()
    got = None
    while time.time() - t0 < timeout:
        got = server_source(page, pid)
        if got == want:
            return True, round(time.time() - t0, 1), got
        time.sleep(1.5)
    return False, round(time.time() - t0, 1), got


def diff_lines(a, b):
    al, bl = a.decode().split('\n'), b.decode().split('\n')
    out = []
    for i in range(max(len(al), len(bl))):
        x = al[i] if i < len(al) else None
        y = bl[i] if i < len(bl) else None
        if x != y:
            out.append(f'L{i + 1}: want={x!r} got={y!r}')
    return '; '.join(out[:6])


def mode_now(page):
    return page.evaluate(
        "() => { const i = document.querySelector('.editor-toggle-switch input[value=rich-text]');"
        " return i ? (i.checked ? 'visual' : 'code') : 'no-switch' }"
    )


def switch(page, to):
    label = 'Visual' if to == 'visual' else 'Code'
    page.locator('.editor-toggle-switch label', has_text=re.compile(f'^{label}$')).click()
    if to == 'visual':
        page.wait_for_function("() => document.querySelectorAll('.table-generator').length >= 2", timeout=20000)
    else:
        page.wait_for_function("() => document.querySelectorAll('.table-generator').length === 0", timeout=20000)
    time.sleep(1)


def cell(page, text, table=None):
    scope = page.locator('.table-generator')
    if table is not None:
        scope = scope.nth(table)
    return scope.locator('td.table-generator-cell', has_text=re.compile('^' + re.escape(text) + '$'))


def textarea_state(page):
    return page.evaluate(
        "() => { const t = document.querySelector('textarea.table-generator-cell-input');"
        " return t ? {value: t.value, start: t.selectionStart, end: t.selectionEnd,"
        " focused: document.activeElement === t} : null }"
    )


def set_clipboard(page, text):
    page.evaluate('t => navigator.clipboard.writeText(t)', text)


def run(page):
    page.goto(f'{BASE}/login')
    page.fill('#email', USER)
    page.fill('#password', PASSWORD)
    page.click('button[type=submit]')
    page.wait_for_url(re.compile(r'/project($|\?|/?$)'), timeout=30000)
    check('LDAP login reaches project list', True, page.url.replace(BASE, ''))
    csrf = page.locator('meta[name="ol-csrfToken"]').get_attribute('content')

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, 'w') as z:
        z.writestr('main.tex', FIXTURE)
    r = page.request.post(
        f'{BASE}/project/new/upload',
        headers={'X-Csrf-Token': csrf},
        multipart={'name': f'a44-{MODE}.zip',
                   'qqfile': {'name': f'a44-{MODE}.zip', 'mimeType': 'application/zip', 'buffer': buf.getvalue()}},
    )
    data = r.json()
    pid = data['project_id']
    check('fixture project uploaded', r.ok and data.get('success'), f'project {pid}')
    base_src = saved_source(page, pid)
    check('uploaded source equals fixture byte for byte', base_src == FIXTURE, f'{len(base_src)} bytes')

    page.goto(f'{BASE}/project/{pid}')
    page.wait_for_selector('.cm-content', timeout=60000)
    page.wait_for_selector('.editor-toggle-switch', timeout=30000)
    time.sleep(3)
    # Dismiss any first-visit dialog that would cover the editor
    for _ in range(3):
        dlg = page.locator('.modal.show, [role=dialog]:visible')
        if dlg.count() == 0:
            break
        note('dialog on open', dlg.first.inner_text()[:200].replace('\n', ' '))
        shot(page, 'dialog')
        page.keyboard.press('Escape')
        time.sleep(1)
    DOC['id'] = page.locator('[data-file-id]', has_text='main.tex').first.get_attribute('data-file-id')
    note('main.tex doc id', DOC['id'])
    note('editor opened in mode', mode_now(page))
    note('page theme', page.evaluate("() => [document.documentElement.dataset.theme || '', document.body.className].join(' ')"))
    if mode_now(page) != 'code':
        switch(page, 'code')
    shot(page, 'code-start')

    # 1. Code -> Visual -> Code without edits
    switch(page, 'visual')
    n = page.locator('.table-generator').count()
    notice = page.get_by_text(re.compile("can.t be displayed", re.I)).count()
    check('Visual mode renders both tables as editable grids', n == 2 and notice == 0, f'grids={n} notices={notice}')
    page.locator('.table-generator').first.scroll_into_view_if_needed()
    shot(page, 'visual-grids')
    switch(page, 'code')
    ok, secs, got = wait_saved(page, pid, FIXTURE, timeout=8)
    check('Code -> Visual -> Code leaves server source byte-identical', ok, f'{len(got)} bytes' if ok else diff_lines(FIXTURE, got))
    z = saved_source(page, pid)
    check('Code -> Visual -> Code: project zip main.tex byte-identical to fixture', z == FIXTURE, f'{len(z)} bytes' if z == FIXTURE else diff_lines(FIXTURE, z))
    switch(page, 'visual')

    # 2. Paste adjacent & and % into the open cell box
    c = cell(page, 'alpha', 0)
    c.scroll_into_view_if_needed()
    c.dblclick()
    page.wait_for_selector('textarea.table-generator-cell-input', timeout=5000)
    page.keyboard.press('Control+a')
    set_clipboard(page, 'a&&b%%c')
    page.evaluate("() => { window.__a44paste = []; window.addEventListener('paste', e => window.__a44paste.push({trusted: e.isTrusted, text: e.clipboardData && e.clipboardData.getData('text/plain')}), true) }")
    page.keyboard.press('Control+v')
    time.sleep(0.5)
    st = textarea_state(page)
    pe = page.evaluate('() => window.__a44paste')
    check('Ctrl+V fired a trusted paste event with the clipboard text', bool(pe) and pe[0]['trusted'] and pe[0]['text'] == 'a&&b%%c', json.dumps(pe))
    check('open box paste a&&b%%c shows a\\&\\&b\\%\\%c with caret at the end',
          st and st['value'] == 'a\\&\\&b\\%\\%c' and st['start'] == st['end'] == 11, json.dumps(st))
    shot(page, 'open-box-paste')
    page.keyboard.press('Enter')
    want1 = expected_after(E1)
    ok, secs, got = wait_saved(page, pid, want1)
    check('open box paste saved exactly once-escaped (only that cell changed)', ok, f'saved after {secs}s' if ok else diff_lines(want1, got))

    # 3. Paste onto a selected cell that is not being edited
    c = cell(page, 'plain', 0)
    c.click()
    time.sleep(0.3)
    set_clipboard(page, 'x&y%z\\&w')
    page.keyboard.press('Control+v')
    time.sleep(1)
    want2 = expected_after(E1, E2)
    ok, secs, got = wait_saved(page, pid, want2)
    check('selected-cell paste x&y%z\\&w saved as x\\&y\\%z\\&w (already-escaped kept once)', ok, f'saved after {secs}s' if ok else diff_lines(want2, got))
    n = page.locator('.table-generator').count()
    notice = page.get_by_text(re.compile("can.t be displayed", re.I)).count()
    check('table stays an editable grid after selected-cell paste', n == 2 and notice == 0, f'grids={n} notices={notice}')
    shot(page, 'selected-cell-paste')

    # 3b. Paste a row separator next to & into the open box
    c = cell(page, 'One', 1)
    c.scroll_into_view_if_needed()
    c.dblclick()
    page.wait_for_selector('textarea.table-generator-cell-input', timeout=5000)
    page.keyboard.press('Control+a')
    set_clipboard(page, 'x\\\\&y')
    page.keyboard.press('Control+v')
    time.sleep(0.5)
    st = textarea_state(page)
    check('open box paste x\\\\&y drops the row separator and shows x\\&y, caret 4',
          st and st['value'] == 'x\\&y' and st['start'] == st['end'] == 4, json.dumps(st))
    page.keyboard.press('Enter')
    want_b = expected_after(E1, E2, E4)
    ok, secs, got = wait_saved(page, pid, want_b)
    check('row-separator paste saved as x\\&y', ok, f'saved after {secs}s' if ok else diff_lines(want_b, got))

    # 3c. & and % as the first keystrokes on a selected cell
    c = cell(page, 'beta', 0)
    c.scroll_into_view_if_needed()
    c.click()
    time.sleep(0.3)
    page.keyboard.type('&')
    page.wait_for_selector('textarea.table-generator-cell-input', timeout=5000)
    page.keyboard.type('%')
    st = textarea_state(page)
    check('first keystrokes & then % on a selected cell show \\&\\%, caret 4',
          st and st['value'] == '\\&\\%' and st['start'] == st['end'] == 4, json.dumps(st))
    page.keyboard.press('Enter')
    want_c = expected_after(E1, E2, E4, E5)
    ok, secs, got = wait_saved(page, pid, want_c)
    check('first-keystroke edit saved as \\&\\%', ok, f'saved after {secs}s' if ok else diff_lines(want_c, got))
    shot(page, 'separator-and-first-key')
    want2 = want_c

    # 4. Caret: type ab, Left, &c%  -> a\&c\%b with the caret before b
    c = cell(page, 'left', 1)
    c.scroll_into_view_if_needed()
    c.dblclick()
    page.wait_for_selector('textarea.table-generator-cell-input', timeout=5000)
    page.keyboard.press('Control+a')
    page.keyboard.type('ab')
    page.keyboard.press('ArrowLeft')
    page.keyboard.type('&c')
    st1 = textarea_state(page)
    check('typing & mid-text keeps the caret where typed (a\\&cb, caret 4)',
          st1 and st1['value'] == 'a\\&cb' and st1['start'] == st1['end'] == 4, json.dumps(st1))
    page.keyboard.type('%')
    st2 = textarea_state(page)
    check('typing % next keeps the caret before b (a\\&c\\%b, caret 6)',
          st2 and st2['value'] == 'a\\&c\\%b' and st2['start'] == st2['end'] == 6, json.dumps(st2))
    shot(page, 'caret-mid-text')
    page.keyboard.press('Enter')
    want3 = expected_after(E1, E2, E4, E5, E3)
    ok, secs, got = wait_saved(page, pid, want3)
    check('caret edit saved as a\\&c\\%b', ok, f'saved after {secs}s' if ok else diff_lines(want3, got))

    # 5. Undo and redo with the cell selected
    c = cell(page, 'a\\&c\\%b', 1)
    if c.count() == 0:
        note('grid text of edited cell', page.locator('.table-generator').nth(1).inner_text()[:200])
        c = page.locator('.table-generator').nth(1).locator('td.table-generator-cell').nth(2)
    c.click()
    time.sleep(0.3)
    page.keyboard.press('Control+z')
    ok, secs, got = wait_saved(page, pid, want2)
    check('Ctrl+Z undoes the caret edit in the saved source', ok, f'saved after {secs}s' if ok else diff_lines(want2, got))
    check('grid shows left again after undo', cell(page, 'left', 1).count() == 1, '')
    shot(page, 'after-undo')
    page.keyboard.press('Control+y')
    ok, secs, got = wait_saved(page, pid, want3)
    check('Ctrl+Y redoes it in the saved source', ok, f'saved after {secs}s' if ok else diff_lines(want3, got))
    page.keyboard.press('Control+z')
    ok_u, _, _ = wait_saved(page, pid, want2)
    page.keyboard.press('Control+Shift+Z')
    ok_r, secs, got = wait_saved(page, pid, want3)
    check('Ctrl+Z then Ctrl+Shift+Z also round-trips', ok_u and ok_r, f'undo={ok_u} redo={ok_r}')
    shot(page, 'after-redo')

    # 6. Visual -> Code -> Visual after the edits changes nothing more
    switch(page, 'code')
    ok, secs, got = wait_saved(page, pid, want3, timeout=8)
    check('Visual -> Code after edits leaves saved source unchanged', ok, '' if ok else diff_lines(want3, got))
    shot(page, 'code-after-edits')
    switch(page, 'visual')

    # 7. Reload
    page.reload()
    page.wait_for_selector('.cm-content', timeout=60000)
    page.wait_for_selector('.editor-toggle-switch', timeout=30000)
    time.sleep(3)
    check('reload reopens in Visual mode', mode_now(page) == 'visual', mode_now(page))
    try:
        page.wait_for_function("() => document.querySelectorAll('.table-generator').length >= 2", timeout=20000)
    except Exception:
        pass
    texts = [cell(page, t).count() for t in ['a\\&\\&b\\%\\%c', 'x\\&y\\%z\\&w', 'a\\&c\\%b', 'x\\&y', '\\&\\%']]
    check('reloaded grids show all five edited cells', texts == [1, 1, 1, 1, 1], json.dumps(texts))
    ok, secs, got = wait_saved(page, pid, want3, timeout=8)
    check('server source after reload equals expected byte for byte', ok, f'{len(got)} bytes' if ok else diff_lines(want3, got))
    z = saved_source(page, pid)
    check('project zip main.tex after reload equals expected byte for byte', z == want3, f'{len(z)} bytes' if z == want3 else diff_lines(want3, z))
    with open(f'{OUT}/{MODE}-saved-main.tex', 'wb') as f:
        f.write(z)
    page.locator('.table-generator').first.scroll_into_view_if_needed()
    shot(page, 'after-reload')

    # 8. Compile. Auto-compiles from the edits may still be queued (one
    # compile per user); wait until the user's queue is idle, then request a
    # compile and read the response of POST /project/<id>/compile itself
    # (not /compile/queue/... calls).
    idle_for = 0
    t0 = time.time()
    while time.time() - t0 < 180 and idle_for < 3:
        q = page.request.get(f'{BASE}/project/{pid}/compile/queue').json()
        idle_for = idle_for + 1 if q.get('state') == 'idle' else 0
        time.sleep(1.5)
    note('compile queue idle before compile', f'{idle_for >= 3} after {round(time.time() - t0, 1)}s')
    compile_path = f'/project/{pid}/compile'
    btn = page.locator('button:has-text("Recompile"):visible')
    with page.expect_response(lambda r: urlparse(r.url).path == compile_path and r.request.method == 'POST', timeout=180000) as resp_info:
        if btn.count():
            btn.first.click()
            how = 'Recompile button'
        else:
            page.locator('.cm-content').first.click()
            page.keyboard.press('Control+Enter')
            how = 'Ctrl+Enter'
    resp = resp_info.value
    body = resp.json()
    note('compile triggered by', how)
    check('compile status success', body.get('status') == 'success', body.get('status'))
    files = {f['path']: f['url'] for f in body.get('outputFiles', [])}
    pdf = page.request.get(BASE + files['output.pdf'])
    with open(f'{OUT}/{MODE}-output.pdf', 'wb') as f:
        f.write(pdf.body())
    text = '\n'.join(pg.extract_text() for pg in PdfReader(io.BytesIO(pdf.body())).pages)
    with open(f'{OUT}/{MODE}-pdf-text.txt', 'w') as f:
        f.write(text)
    flat = re.sub(r'\s+', '', text)
    for s in ['a&&b%%c', 'x&y%z&w', 'a&c%b', 'x&yTwo', '&%bold', 'kg', 'Equation(1)', 'Table1', 'E=mc']:
        check(f'PDF text contains {s}', s in flat, '')
    check('PDF has no unresolved ?? references', '??' not in flat, '')
    log = page.request.get(BASE + files['output.log']).text()
    with open(f'{OUT}/{MODE}-output.log', 'w') as f:
        f.write(log)
    errs = [l for l in log.split('\n') if l.startswith('!') or 'undefined' in l.lower()]
    check('compile log has no errors or undefined references', not errs, json.dumps(errs[:5]))
    try:
        page.wait_for_selector('.pdfjs-viewer-inner .page, .pdf-viewer .page', timeout=20000)
    except Exception:
        pass
    time.sleep(2)
    shot(page, 'compiled')
    if BASE_MODE == 'phone':
        pdf_toggle = page.locator('button:has-text("PDF"):visible, [role=tab]:has-text("PDF"):visible')
        if pdf_toggle.count():
            pdf_toggle.first.click()
            time.sleep(3)
            shot(page, 'pdf-pane')


main()
