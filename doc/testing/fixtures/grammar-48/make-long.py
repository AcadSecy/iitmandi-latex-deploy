"""Builds long.tex, a 39,000-word LaTeX document, from the repository's
Markdown docs, for timing the grammar checkers (#48).

usage: python3 make-long.py REPO_ROOT > long.tex

Headings become chapters and sections, code blocks verbatim, inline code
\\texttt, links \\href; tables are dropped. The text is real and varied, so
a checker's cache cannot shortcut repeated sentences.
"""
import glob
import re
import sys

root = sys.argv[1]
files = sorted(f for d in ('doc', 'docs', 'deploy', 'tools')
               for f in glob.glob(f'{root}/{d}/**/*.md', recursive=True))


def esc(t):
    return re.sub(r'([%&#_$])', r'\\\1', t)


out = ['\\documentclass{report}', '\\begin{document}']
for f in files:
    text = open(f).read()
    text = re.sub(r'```.*?```', lambda m: '\n\\begin{verbatim}\n' + m.group(0).strip('`').split('\n', 1)[-1]
                  + '\n\\end{verbatim}\n', text, flags=re.S)
    lines = []
    in_verb = False
    for line in text.split('\n'):
        if line.startswith('\\begin{verbatim}') or line.startswith('\\end{verbatim}'):
            in_verb = line.startswith('\\begin')
            lines.append(line)
            continue
        if in_verb:
            lines.append(line)
            continue
        if line.startswith('|'):
            continue
        m = re.match(r'^(#+)\s+(.*)', line)
        if m:
            cmd = ['chapter', 'section', 'subsection'][min(len(m.group(1)), 3) - 1]
            lines.append(f'\\{cmd}{{{esc(m.group(2))}}}')
            continue
        line = re.sub(r'^\s*[-*]\s+', r'\\item ', line)
        line = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', lambda m: '\\href{' + m.group(2) + '}{' + m.group(1) + '}', line)
        parts = re.split(r'(`[^`]+`)', line)
        line = ''.join('\\texttt{' + esc(p[1:-1]) + '}' if len(p) > 1 and p[0] == p[-1] == '`'
                       else esc(p).replace('**', '') for p in parts)
        lines.append(line)
    out.append('\n'.join(lines))
out.append('\\end{document}')
print('\n'.join(out))
