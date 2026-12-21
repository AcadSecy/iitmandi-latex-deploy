#!/usr/bin/env python3
"""#121: compile from scratch after .bib and \\input changes, through the web API.

    scratch-121.py BASE CREDS OUTDIR [TEXLIVE_IMAGE]

A  first build of a biblatex/biber report with one \\input file; it cites delta, not yet in the .bib
N  after retitling, removing gamma, adding delta and epsilon and lengthening the \\input file:
   a normal recompile
B  Clear cached files (DELETE /project/:id/output), then recompile
L  the same sources built clean with latexmk in TEXLIVE_IMAGE, for the page count
After A, N and B the editor is opened to read the keys the citation picker (#14) lists and the
keys the project health panel (#49) flags.
Also: Clear cached files while a compile runs, and after a failed build.
Writes OUTDIR/results.json and OUTDIR/results.md; keeps each stage's output.pdf and output.log.
"""
import json
import os
import re
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, os.path.dirname(__file__))
from app import Session, creds, mongo_container, pdf_facts, root_folder  # noqa: E402
from playwright.sync_api import sync_playwright  # noqa: E402

base, cred_file, out = sys.argv[1], sys.argv[2], sys.argv[3]
mongo_container()  # stop before any project is created
image = sys.argv[4] if len(sys.argv) > 4 else 'iitmandi/texlive-pi:2026.1'
os.makedirs(out, exist_ok=True)


def bib(entries):
    return '\n'.join(f'@article{{{key},\n  author={{Tester, T.}},\n  title={{{title}}},\n  journal={{J. Tests}},\n'
                     f'  year={{2026}}\n}}\n' for key, title in entries)


BIB_A = [('alpha', 'Alpha original'), ('beta', 'Beta original'), ('gamma', 'Gamma original')]
BIB_B = [('alpha', 'Alpha RETITLED'), ('beta', 'Beta RETITLED'),
         ('delta', 'Delta added'), ('epsilon', 'Epsilon added')]
MAIN = r'''\documentclass{report}
\usepackage[backend=biber]{biblatex}
\addbibresource{refs.bib}
\usepackage{lipsum,tikz}
\begin{document}
Marker MAINSTART. Cited: %s.
\input{body}
\printbibliography
\end{document}
'''
CITE_A = r'\cite{alpha}, \cite{beta}, \cite{gamma}, \cite{delta}'
CITE_B = r'\cite{alpha}, \cite{beta}, \cite{delta}, \cite{epsilon}'


def body(paragraphs):
    return f'Marker BODY{paragraphs}.\n\\lipsum[1-{paragraphs}]\n'


FILES_A = {'main.tex': MAIN % CITE_A, 'body.tex': body(4), 'refs.bib': bib(BIB_A)}
FILES_B = {'main.tex': MAIN % CITE_B, 'body.tex': body(40), 'refs.bib': bib(BIB_B)}
SLOW = ('\\foreach \\p in {1,...,400} {\\begin{tikzpicture}\\foreach \\i in {1,...,150} '
        '{\\fill (rnd*10,rnd*14) circle (0.08);}\\end{tikzpicture}\\newpage}\n')
WARN = re.compile(r'undefined references|Please rerun|Citation .* undefined|Please \(re\)run Biber')


def record(s, name, result):
    pdf, log = s.output(result, 'output.pdf'), s.output(result, 'output.log') or b''
    if pdf:
        open(f'{out}/{name}.pdf', 'wb').write(pdf)
    open(f'{out}/{name}.log', 'wb').write(log)
    facts = pdf_facts(pdf)
    text = facts.pop('text')
    build = next((f.get('build') for f in result.get('outputFiles', []) if f.get('path') == 'output.pdf'), None)
    log_text = log.decode('utf-8', 'replace')
    return {'stage': name, 'status': result.get('status'), 'http': result['_http'], 'seconds': result['_seconds'],
            'build': build, **facts,
            'titles': sorted(set(re.findall(r'(\w+ (?:original|RETITLED|added))', text))),
            'markers': sorted(set(re.findall(r'Marker (\w+)', text))),
            'unresolved_cites': sorted(set(re.findall(r'\b(alpha|beta|gamma|delta|epsilon)\b', text))),
            'log_warnings': sorted(set(WARN.findall(log_text)))}


def latexmk(files):
    with tempfile.TemporaryDirectory() as d:
        for path, content in files.items():
            open(os.path.join(d, path), 'w').write(content)
        os.chmod(d, 0o777)
        run = subprocess.run(['docker', 'run', '--rm', '--network', 'none', '-v', f'{d}:/w', '-w', '/w', image,
                              'latexmk', '-pdf', '-interaction=nonstopmode', 'main.tex'], capture_output=True)
        pdf = open(os.path.join(d, 'main.pdf'), 'rb').read() if os.path.exists(os.path.join(d, 'main.pdf')) else None
    facts = pdf_facts(pdf)
    text = facts.pop('text')
    return {'stage': 'L latexmk clean', 'status': 'success' if run.returncode == 0 else f'exit {run.returncode}',
            **facts, 'titles': sorted(set(re.findall(r'(\w+ (?:original|RETITLED|added))', text)))}


# The editor view, to put the cursor inside \cite{alpha} for the picker's Ctrl-Space.
CITE_CURSOR = """() => {
  const view = document.querySelector('.cm-content').cmView.view
  const at = view.state.doc.toString().indexOf('\\\\cite{alpha') + '\\\\cite{al'.length
  view.dispatch({selection: {anchor: at}})
  view.focus()
  return at
}"""


def editor_keys(page, pid, name):
    """Keys the citation picker lists (#14) and keys the project health panel flags (#49)."""
    page.goto(f'{base}/project/{pid}')
    page.get_by_role('button', name='Recompile').first.wait_for(timeout=120000)
    page.get_by_role('button', name=re.compile('^Compiling')).first.wait_for(state='hidden', timeout=300000)
    page.wait_for_timeout(3000)
    page.wait_for_timeout(1000)
    if not page.locator('.project-health-panel').first.is_visible():  # the rail keeps its last tab open
        page.get_by_role('tab', name='Project health').first.click()
    page.locator('.project-health-panel').first.wait_for(timeout=30000)
    page.wait_for_timeout(2000)
    health = page.locator('.project-health-panel').first
    flagged = sorted(page.locator('.project-health-key').all_inner_texts())
    none = page.locator('.project-health-none').count() > 0
    page.screenshot(path=f'{out}/{name}-health.png')
    page.evaluate(CITE_CURSOR)
    page.keyboard.press('Control+Space')
    page.get_by_text('Select references').first.wait_for(timeout=30000)
    page.wait_for_timeout(2000)
    listed = sorted(page.locator('.search-result-hit .float-end').all_inner_texts())
    page.screenshot(path=f'{out}/{name}-picker.png')
    page.keyboard.press('Escape')
    return {'stage': f'{name} editor', 'picker_keys': listed, 'health_keys': flagged,
            'health_none': none, 'health_text': health.inner_text()[:300]}


email, password = creds(cred_file)
s = Session(base, email, password)
pw = sync_playwright().start()
browser = pw.chromium.launch(args=['--disable-gpu'])  # GPU init hangs on this machine
page = browser.new_page(viewport={'width': 1440, 'height': 900})
page.goto(f'{base}/login')
page.fill('input[name="email"]', email)
page.fill('input[name="password"]', password)
page.click('button[type="submit"]')
page.wait_for_url('**/project', timeout=60000)

pid = s.upload_project(f'Scratch 121 {int(time.time())}', FILES_A)
root = root_folder(pid)
rows = [record(s, 'A-first', s.compile(pid))]
rows.append(editor_keys(page, pid, 'A'))
for path, content in FILES_B.items():
    s.replace_file(pid, root, path, content)
rows.append(record(s, 'N-normal-recompile', s.compile(pid)))
rows.append(editor_keys(page, pid, 'N'))
rows.append({'stage': 'clear', 'http': s.clear_cache(pid)})
rows.append(record(s, 'B-after-clear', s.compile(pid)))
rows.append(editor_keys(page, pid, 'B'))
browser.close()
pw.stop()
rows.append(latexmk(FILES_B))

# Clear while a compile runs: lengthen the body so the compile takes a few seconds.
s.replace_file(pid, root, 'body.tex', body(40) + SLOW)
holder = {}
t = threading.Thread(target=lambda: holder.update(r=s.compile(pid)))
t.start()
time.sleep(4)
cleared_at, clear_code = time.time(), s.clear_cache(pid)
t.join()
rows.append({'stage': 'clear-during-compile', 'clear_http': clear_code, 'status': holder['r'].get('status'),
             'compile_seconds': holder['r']['_seconds'],
             'files': sorted(f['path'] for f in holder['r'].get('outputFiles', []))})
rows.append(record(s, 'after-clear-during-compile', s.compile(pid)))

# A failed build behind the clear: break main.tex, compile, clear, compile again still broken.
s.replace_file(pid, root, 'main.tex', (MAIN % CITE_B).replace(r'\input{body}', r'\input{body}\input{doesnotexist}'))
rows.append(record(s, 'F-failed', s.compile(pid)))
rows.append({'stage': 'clear-after-failed', 'http': s.clear_cache(pid)})
rows.append(record(s, 'F-failed-after-clear', s.compile(pid)))

json.dump({'project': pid, 'rows': rows}, open(f'{out}/results.json', 'w'), indent=1)
keys = ['stage', 'status', 'build', 'sha256', 'pages', 'titles', 'markers', 'unresolved_cites', 'log_warnings',
        'picker_keys', 'health_keys', 'health_none']
lines = ['| ' + ' | '.join(keys) + ' |', '|' + ' --- |' * len(keys)]
for r in rows:
    lines.append('| ' + ' | '.join(str(r.get(k, '')) for k in keys) + ' |')
extra = [r for r in rows if r['stage'] in ('clear', 'clear-during-compile', 'clear-after-failed')]
open(f'{out}/results.md', 'w').write('\n'.join(lines) + '\n\n' + '\n'.join(json.dumps(r) for r in extra) + '\n')
print('\n'.join(lines))
print('\n'.join(json.dumps(r) for r in extra))
