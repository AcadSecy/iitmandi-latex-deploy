#!/usr/bin/env python3
"""#101: a failed compile recovers after the source is corrected, in the editor.

    recover-101.py BASE CREDS OUTDIR

Two projects, main.tex with chapters/ch1 and chapters/ch2, one with \\include and one with \\input.
Stage A builds clean (marker STAGEA). Stage B breaks chapters/ch2.tex three ways in turn:
  B1 an undefined control sequence, B2 an unclosed itemize, B3 a missing \\input file (no PDF).
For each: the compile status, the first error's log location, where "Go to code location" puts
the cursor, the banner over the preview, the viewer text, and what the compile's output.pdf URL
serves. Stage C repairs ch2 (marker STAGEC) and compiles once. Writes OUTDIR/results.json and .md.
"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from app import Session, creds, pdf_facts  # noqa: E402

base, cred_file, out = sys.argv[1].rstrip('/'), sys.argv[2], sys.argv[3]
os.makedirs(out, exist_ok=True)
email, password = creds(cred_file)

MAIN = ('\\documentclass{{report}}\n\\begin{{document}}\nMain text.\n\\{0}{{chapters/ch1}}\n'
        '\\{0}{{chapters/ch2}}\n\\end{{document}}\n')
CH1 = '\\chapter{One}\nFirst chapter.\n'
GOOD = '\\chapter{{Two}}\nMarker {0} in chapter two.\n\nA second paragraph.\n'
BROKEN = {
    # line 3 holds the error in each
    'B1-undefined-command': '\\chapter{Two}\nMarker STAGEB in chapter two.\n\\undefinedcommandxyz\nAfter.\n',
    'B2-unclosed-itemize': '\\chapter{Two}\nMarker STAGEB in chapter two.\n\\begin{itemize}\n\\item one\n',
    'B3-missing-input': '\\chapter{Two}\nMarker STAGEB in chapter two.\n\\input{doesnotexist}\nAfter.\n',
}
BANNERS = {
    'stale': 'The latest compile failed. This is the PDF from your last successful compile.',
    'stop': 'You stopped this compile.',
    'timeout': 'This compile reached its time limit.',
}

# The editor's cursor line and text, read from CodeMirror's view.
CURSOR = '''() => {
  const view = document.querySelector('.cm-content').cmView.view
  const line = view.state.doc.lineAt(view.state.selection.main.head)
  return {line: line.number, text: line.text}
}'''

api = Session(base, email, password)
rows = []

with sync_playwright() as p:
    browser = p.chromium.launch(args=['--disable-gpu'])  # GPU init hangs on this machine
    page = browser.new_page(viewport={'width': 1440, 'height': 900})
    page.goto(f'{base}/login')
    page.fill('input[name="email"]', email)
    page.fill('input[name="password"]', password)
    page.click('button[type="submit"]')
    page.wait_for_url('**/project', timeout=60000)
    busy = re.compile('^Compiling')
    responses = []

    def on_response(r):
        if r.request.method == 'POST' and r.url.split('?')[0].endswith('/compile'):
            responses.append(r)
    page.on('response', on_response)

    def wait_compile():
        page.wait_for_timeout(1500)
        page.get_by_role('button', name=busy).first.wait_for(state='hidden', timeout=300000)
        page.wait_for_timeout(3000)

    def open_file(name):
        item = page.get_by_role('treeitem', name=name)
        if not item.count() or not item.first.is_visible():
            page.get_by_role('treeitem', name='chapters').first.click()
            page.wait_for_timeout(800)
        page.get_by_role('treeitem', name=name).first.click()
        page.wait_for_timeout(1500)

    def set_text(text):
        page.locator('.cm-content').first.click()
        page.keyboard.press('Control+A')
        page.keyboard.insert_text(text)
        page.wait_for_timeout(1500)

    def recompile():
        page.get_by_role('button', name='Recompile').first.click()
        wait_compile()

    def state(label, variant):
        result = responses[-1].json() if responses else {}
        pdf_entry = next((f for f in result.get('outputFiles', []) if f.get('path') == 'output.pdf'), None)
        served = api.output(result, 'output.pdf') if pdf_entry else None
        facts = pdf_facts(served)
        viewer_text = page.locator('.pdfjs-viewer-inner').first.inner_text() if page.locator(
            '.pdfjs-viewer-inner').count() else ''
        row = {'variant': variant, 'stage': label, 'status': result.get('status'),
               'build': pdf_entry.get('build') if pdf_entry else None,
               'served_pdf_bytes': facts['bytes'], 'served_pdf_pages': facts['pages'],
               'served_pdf_sha256': facts['sha256'], 'served_pdf_head': (served or b'')[:9].decode('latin1'),
               'banner': next((k for k, t in BANNERS.items() if page.get_by_text(t).count()), None),
               'viewer_markers': sorted(set(re.findall(r'STAGE[ABC]', viewer_text))),
               'back_to_pdf_enabled': bool(page.get_by_role('button', name='Back to PDF').count()
                                           and page.get_by_role('button', name='Back to PDF').first.is_enabled())}
        return row

    def first_error_jump(tag):
        # Put the cursor on line 1 first, so a jump that does nothing is visible.
        page.locator('.cm-content').first.click()
        page.keyboard.press('Control+Home')
        logs = page.get_by_role('button', name=re.compile('^View logs|^Logs'))
        if not page.locator('.logs-pane-content').first.is_visible() and logs.count() and logs.first.is_visible():
            logs.first.click()
            page.wait_for_timeout(1500)
        location = page.locator('.log-entry-location').first
        loc_text = location.inner_text().strip('\u202a\u202c') if location.count() else None
        page.screenshot(path=f'{out}/{tag}-logs.png')
        jump = page.get_by_role('button', name='Go to code location', exact=True)
        jumped = None
        if jump.count():
            jump.first.click()
            page.wait_for_timeout(1500)
            jumped = {'open_file': page.locator('[role=treeitem][aria-selected=true]').first.inner_text().split('\n')[1],
                      'cursor': page.evaluate(CURSOR),
                      # Recorded, not gated: whether the cursor's line carries the active-line highlight.
                      'line_highlighted': page.locator('.cm-activeLine').count() > 0}
            page.screenshot(path=f'{out}/{tag}-jumped.png')
        return loc_text, jumped

    for variant in ('include', 'input'):
        files = {'main.tex': MAIN.format(variant), 'chapters/ch1.tex': CH1, 'chapters/ch2.tex': GOOD.format('STAGEA')}
        pid = api.upload_project(f'Recover 101 {variant}', files)
        page.goto(f'{base}/project/{pid}')
        page.get_by_role('button', name='Recompile').first.wait_for(timeout=120000)
        wait_compile()
        a = state('A-good', variant)
        page.screenshot(path=f'{out}/{variant}-A-good.png')
        rows.append(a)
        for label, text in BROKEN.items():
            open_file('ch2.tex')
            set_text(text)
            recompile()
            row = state(label, variant)
            page.screenshot(path=f'{out}/{variant}-{label}-preview.png')
            row['log_location'], row['jump'] = first_error_jump(f'{variant}-{label}')
            back = page.get_by_role('button', name='Back to PDF')
            if back.count() and back.first.is_enabled():
                back.first.click()
                page.wait_for_timeout(2000)
                row['banner_after_back'] = next((k for k, t in BANNERS.items() if page.get_by_text(t).count()), None)
                row['viewer_markers_after_back'] = sorted(set(re.findall(
                    r'STAGE[ABC]', page.locator('.pdfjs-viewer-inner').first.inner_text())))
                page.screenshot(path=f'{out}/{variant}-{label}-back-to-pdf.png')
            rows.append(row)
            print(json.dumps(row), flush=True)
        open_file('ch2.tex')
        set_text(GOOD.format('STAGEC'))
        recompile()
        c = state('C-repaired', variant)
        page.screenshot(path=f'{out}/{variant}-C-repaired.png')
        c['build_differs_from_A'] = c['build'] != a['build']
        c['pdf_differs_from_A'] = c['served_pdf_sha256'] != a['served_pdf_sha256']
        rows.append(c)
        print(json.dumps(c), flush=True)
    browser.close()

json.dump(rows, open(f'{out}/results.json', 'w'), indent=1)
keys = ['variant', 'stage', 'status', 'build', 'served_pdf_bytes', 'served_pdf_pages', 'served_pdf_head', 'banner',
        'viewer_markers', 'back_to_pdf_enabled', 'log_location', 'jump', 'banner_after_back', 'viewer_markers_after_back']
lines = ['| ' + ' | '.join(keys) + ' |', '|' + ' --- |' * len(keys)]
lines += ['| ' + ' | '.join(str(r.get(k, '')) for k in keys) + ' |' for r in rows]
open(f'{out}/results.md', 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines))
