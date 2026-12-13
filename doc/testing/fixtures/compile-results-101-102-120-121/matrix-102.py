#!/usr/bin/env python3
"""#102: what the viewer says after Stop and after the time limit, with and without pages typeset.

    matrix-102.py BASE CREDS OUTDIR [STOP_AFTER_S]

Cases: stop-pages, stop-nopages, timeout-pages, timeout-nopages. For each the editor opens the
project (auto compile), Stop is pressed after STOP_AFTER_S (default 20 s) or the compile runs to
the time limit. Recorded per case: the compile response (status, output files), the real output.pdf
from that response (bytes, pdfinfo pages), the viewer's banner text, viewer pages, whether Back to
PDF and Download PDF are offered, and screenshots. Writes OUTDIR/matrix.json and OUTDIR/matrix.md.
"""
import json
import os
import re
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from app import Session, creds, pdf_facts  # noqa: E402

base, cred_file, out = sys.argv[1].rstrip('/'), sys.argv[2], sys.argv[3]
stop_after = int(sys.argv[4]) if len(sys.argv) > 4 else 20
os.makedirs(out, exist_ok=True)
email, password = creds(cred_file)

# Pages: same document as services/clsi/test/docker/GracefulStop.test.js, one page every few seconds.
PAGES = r"""\documentclass{article}
\newcount\pageno
\newcount\spin
\begin{document}
\loop
\section{Section \the\pageno}
Text of section \the\pageno.
{\spin=0 \loop\advance\spin by 1 \ifnum\spin<2000000 \repeat}
\newpage
\advance\pageno by 1
\ifnum\pageno<1000 \repeat
\end{document}
"""
# No pages: the spin runs in the preamble, so nothing is shipped out before the stop or the limit.
NOPAGES = r"""\documentclass{article}
\newcount\spin
{\spin=0 \loop\advance\spin by 1 \ifnum\spin<2000000000 \repeat}
\begin{document}
Never reached.
\end{document}
"""
BANNERS = {
    'stop': 'You stopped this compile. The PDF has the pages typeset before it stopped.',
    'timeout': 'This compile reached its time limit. The PDF has the pages typeset before it stopped.',
    'stale': 'The latest compile failed. This is the PDF from your last successful compile.',
}

api = Session(base, email, password)
cases = [('stop-pages', PAGES, True), ('stop-nopages', NOPAGES, True),
         ('timeout-pages', PAGES, False), ('timeout-nopages', NOPAGES, False)]
projects = {name: api.upload_project(f'Matrix 102 {name}', {'main.tex': src}) for name, src, _ in cases}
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

    def enabled(name):
        btn = page.get_by_role('button', name=name)
        return bool(btn.count() and btn.first.is_visible() and btn.first.is_enabled())

    def download_offered():
        link = page.get_by_role('link', name=re.compile('^Download PDF'))
        button = page.get_by_role('button', name=re.compile('^Download PDF'))
        return bool((link.count() and link.first.is_visible()) or (button.count() and button.first.is_enabled()))

    def banner():
        found = [key for key, text in BANNERS.items() if page.get_by_text(text).count()]
        return found[0] if found else None

    for name, _, stop in cases:
        responses = []

        def on_response(r, responses=responses):
            if r.request.method == 'POST' and r.url.split('?')[0].endswith('/compile'):
                responses.append(r)
        page.on('response', on_response)
        page.goto(f'{base}/project/{projects[name]}')
        page.get_by_role('button', name=busy).first.wait_for(timeout=300000)
        if stop:
            page.wait_for_timeout(stop_after * 1000)
            page.get_by_role('button', name='Toggle compile options menu').first.click()
            page.get_by_text('Stop compilation', exact=True).first.click()
        page.get_by_role('button', name=busy).first.wait_for(state='hidden', timeout=600000)
        page.wait_for_timeout(4000)
        page.remove_listener('response', on_response)
        result = responses[-1].json() if responses else {}
        files = result.get('outputFiles', [])
        pdf_entry = next((f for f in files if f.get('path') == 'output.pdf'), None)
        pdf = api.output(result, 'output.pdf') if pdf_entry else None
        facts = pdf_facts(pdf)
        facts.pop('text')
        row = {'case': name, 'status': result.get('status'), 'output_files': sorted(f['path'] for f in files),
               'pdf_entry': {k: pdf_entry.get(k) for k in ('build', 'partial', 'size') if k in pdf_entry} if pdf_entry else None,
               'pdf_bytes': facts['bytes'], 'pdf_pages': facts['pages'], 'pdf_head': (pdf or b'')[:9].decode('latin1'),
               'viewer_pages': page.locator('.pdfjs-viewer-inner .page').count(), 'banner': banner(),
               'back_to_pdf': enabled('Back to PDF'), 'download_pdf': download_offered()}
        page.screenshot(path=f'{out}/{name}-1-after.png')
        logs = page.get_by_role('button', name=re.compile('^View logs|^Logs'))
        if logs.count():
            logs.first.click()
            page.wait_for_timeout(1500)
            row['back_to_pdf_from_logs'] = enabled('Back to PDF')
            row['download_pdf_from_logs'] = download_offered()
            page.screenshot(path=f'{out}/{name}-2-logs.png')
        rows.append(row)
        print(json.dumps(row), flush=True)
    browser.close()

json.dump(rows, open(f'{out}/matrix.json', 'w'), indent=1)
keys = ['case', 'status', 'pdf_entry', 'pdf_bytes', 'pdf_pages', 'viewer_pages', 'banner', 'back_to_pdf',
        'download_pdf', 'back_to_pdf_from_logs', 'download_pdf_from_logs']
lines = ['| ' + ' | '.join(keys) + ' |', '|' + ' --- |' * len(keys)]
lines += ['| ' + ' | '.join(str(r.get(k, '')) for k in keys) + ' |' for r in rows]
open(f'{out}/matrix.md', 'w').write('\n'.join(lines) + '\n')
print('\n'.join(lines))
