"""Check that operator and user guides name only real settings and scripts.

Scans deploy/server/README.md, deploy/server/operations/*.md, docs/*.md,
docs/sessions/*.md, doc/testing/fixtures/*/README.md, and
services/web/app/views/general/help.pug for:
- backticked environment-variable settings that no longer appear in non-test
  code or config files
- broken relative Markdown links
- backticked repository file paths that no longer exist
- python3, node, bash, and sh script invocations pointing at missing scripts

Run by CI in .github/workflows/pi-image.yml alongside the other deploy tests.
"""
from pathlib import Path
import random
import re
import string
import tempfile
import time
import unittest

REPO_ROOT = Path(__file__).resolve().parents[2]
CODE_ROOTS = (
    'services',
    'server-ce',
    'deploy',
    'tools',
    'libraries',
    'doc/testing/fixtures',
    '.github',
)
CODE_SUFFIXES = {
    '.js', '.mjs', '.cjs', '.ts', '.tsx', '.py', '.sh', '.yml', '.yaml',
    '.env', '.example', '.pug', '.java', '.template', '.conf', '.cfg', '.service',
}
CODE_NAMES = {'Dockerfile', 'Makefile', 'run', 'Dockerfile-texlive'}
IGNORE_DIRS = {'.git', 'node_modules', '__pycache__', '.yarn', '.cache'}

SETTING_PREFIXES = (
    'OVERLEAF_', 'COMPILE_', 'EDITOR_SESSION_', 'STORAGE_', 'HANDWRITING_',
    'WORD_IMPORT_', 'PDF_TO_WORD_', 'ENABLE_', 'CONVERSION_PILOT_',
    'MAX_UPLOAD_', 'SHARE_LINKS_', 'TRASH_RETENTION_', 'AUDIT_LOG_', 'ALERT_',
    'MONITOR_', 'LATEX_', 'GIT_', 'TEX_LIVE_', 'ALL_TEX_LIVE_', 'TEXLIVE_',
    'GITHUB_', 'GOOGLE_', 'ASK_AI_', 'BIB_EDITOR_', 'SYMBOL_RECOGNITION_',
    'INSTANCE_STATS_', 'PROJECT_INSPECTION_', 'PANDOC_', 'SMOKE_',
    'SMTP_CHECK_', 'SANDBOXED_', 'COMPOSE_',
)
EXACT_SETTINGS = {
    'EXTERNAL_AUTH',
    'COOKIE_NAME',
    'METHOD_OVERRIDE',
    'CONTINUOUS_BACKGROUND_FLUSH',
    'ENABLED_LINKED_FILE_TYPES',
    'V1_HISTORY_URL_FOR_GIT_BRIDGE',
    'CONVERTER',
    'MONGO_CONTAINER',
}
REPO_PATH_PREFIXES = (
    'deploy/server/', 'deploy/pi/', 'deploy/iitmandi/', 'docs/', 'doc/',
    'services/', 'server-ce/', 'tools/', 'libraries/', 'bin/',
)
SERVER_PATH_MAPS = (
    ('/srv/iitmandi-latex/operations/', 'deploy/server/operations/'),
    ('/srv/iitmandi-latex/', 'deploy/server/'),
    ('/work/drill/', 'doc/testing/restore-drill/'),
    ('drill/', 'doc/testing/restore-drill/'),
)

WORD_RE = re.compile(r'\b[A-Z][A-Z0-9_]{2,}\b')
SETTING_TOKEN_RE = re.compile(r'`([A-Z][A-Z0-9_]{2,})(?:=[^`\n]*)?`')
LINK_RE = re.compile(r'\[[^\]]*\]\(([^)#\s]+)(?:#[^)\s]*)?\)')
REPO_PATH_RE = re.compile(r'`([A-Za-z0-9_./*-]+(?::\d+)?)`')
SCRIPT_CMD_RE = re.compile(
    r'\b(?:python3|node|bash|sh)\s+'
    r'(?!-c\b)(?:--?[A-Za-z0-9-]+(?:=\S+)?\s+)*'
    r'["\']?([^\s"\'`]+\.(?:py|mjs|sh))["\']?'
)
# Only check settings written as backticked tokens or standalone assignments in fenced blocks.
FENCED_ASSIGN_RE = re.compile(r'^[ \t]*([A-Z][A-Z0-9_]{2,})=', re.MULTILINE)
FENCED_BLOCK_RE = re.compile(r'^```[^\n]*\n(.*?)^```[ \t]*$', re.DOTALL | re.MULTILINE)


def is_setting_name(name):
    return name in EXACT_SETTINGS or name.startswith(SETTING_PREFIXES)


def is_test_source(path):
    name = path.name
    return (
        name == 'test_guides.py'
        or name.startswith('test_')
        or '.test.' in name
        or '.spec.' in name
    )


def guide_files(root):
    guides = [
        root / 'deploy/server/README.md',
        *sorted((root / 'deploy/server/operations').glob('*.md')),
        *sorted((root / 'docs').glob('*.md')),
        *sorted((root / 'docs/sessions').glob('*.md')),
        *sorted((root / 'doc/testing/fixtures').glob('*/README.md')),
        root / 'services/web/app/views/general/help.pug',
    ]
    return [p for p in guides if p.is_file()]


def collect_code_identifiers(root):
    identifiers = set()
    for rel in CODE_ROOTS:
        base = root / rel
        if not base.exists():
            continue
        for path in base.rglob('*'):
            if not path.is_file() or is_test_source(path):
                continue
            if any(part in IGNORE_DIRS for part in path.parts):
                continue
            if path.suffix in CODE_SUFFIXES or path.name in CODE_NAMES:
                try:
                    text = path.read_text(encoding='utf-8', errors='ignore')
                except OSError:
                    continue
                identifiers.update(WORD_RE.findall(text))
    return identifiers


def resolve_script(token, guide, root):
    if token.startswith(('~/', '/tmp/', '$', '<')) or '$' in token:
        return None
    for server_prefix, repo_prefix in SERVER_PATH_MAPS:
        if token.startswith(server_prefix):
            return root / (repo_prefix + token[len(server_prefix):])
    candidates = [guide.parent / token, root / token]
    if token.startswith('modules/'):
        candidates.append(root / 'services/web' / token)
    if token.startswith('operations/'):
        candidates.append(root / 'deploy/server' / token)
    if '/' not in token and (root / 'deploy/server') in guide.parents:
        candidates.extend([
            root / 'deploy/server' / token,
            root / 'deploy/server/operations' / token,
        ])
    for candidate in candidates:
        if candidate.exists():
            return candidate
    return candidates[0]


def find_guide_issues(root, guides=None, code_identifiers=None):
    guides = guide_files(root) if guides is None else guides
    if code_identifiers is None:
        code_identifiers = collect_code_identifiers(root)
    issues = []

    for guide in guides:
        rel_guide = guide.relative_to(root)
        text = guide.read_text(encoding='utf-8')
        names = {
            m.group(1)
            for m in SETTING_TOKEN_RE.finditer(text)
            if is_setting_name(m.group(1))
        }
        for block in FENCED_BLOCK_RE.finditer(text):
            for match in FENCED_ASSIGN_RE.finditer(block.group(1)):
                if is_setting_name(match.group(1)):
                    names.add(match.group(1))
        for name in sorted(names):
            if name not in code_identifiers:
                issues.append(f'{rel_guide}: unknown setting {name}')

        for match in LINK_RE.finditer(text):
            target = match.group(1).strip()
            if not target or target.startswith(('http://', 'https://', 'mailto:')):
                continue
            resolved = (guide.parent / target).resolve()
            if not resolved.exists():
                issues.append(f'{rel_guide}: broken link {target}')

        for match in REPO_PATH_RE.finditer(text):
            raw = match.group(1)
            if not raw.startswith(REPO_PATH_PREFIXES):
                continue
            if '*' in raw or raw.endswith('/') or '<' in raw or '>' in raw:
                continue
            path_part = raw.split(':', 1)[0]
            if not (root / path_part).exists():
                issues.append(f'{rel_guide}: missing repo path {path_part}')

        for match in SCRIPT_CMD_RE.finditer(text):
            token = match.group(1)
            resolved = resolve_script(token, guide, root)
            if resolved is not None and not resolved.exists():
                issues.append(f'{rel_guide}: missing script {token}')

    return issues


class GuidesMatchCode(unittest.TestCase):
    def test_guides_reference_existing_settings_links_paths_and_scripts(self):
        issues = find_guide_issues(REPO_ROOT)
        self.assertEqual(issues, [], '\n'.join(issues))

    def test_checker_reports_missing_setting_link_path_and_script(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'deploy/server/operations').mkdir(parents=True)
            (root / 'services/web').mkdir(parents=True)
            (root / 'docs/sessions').mkdir(parents=True)
            (root / 'services/web/settings.js').write_text('process.env.OVERLEAF_REAL = 1\n')
            # Test files and test_guides.py itself must not keep deleted settings alive.
            (root / 'services/web/old.test.mjs').write_text('OVERLEAF_STALE_IN_TEST\n')
            (root / 'deploy/server/test_guides.py').write_text('COOKIE_NAME\n')
            (root / 'deploy/server/real.py').write_text('print("ok")\n')
            (root / 'deploy/server/operations/op.py').write_text('print("ok")\n')
            guide = root / 'deploy/server/README.md'
            guide.write_text(
                'See `deploy/server/real.py`, [real](real.py), and `OVERLEAF_REAL=true`.\n'
                'Use `OVERLEAF_MISSING_FLAG=true`, `OVERLEAF_STALE_IN_TEST`, and `COOKIE_NAME`.\n'
                'Open [gone](nope.md) and `services/web/gone.js`.\n'
                'Run `python3 /srv/iitmandi-latex/operations/gone.py`.\n'
                'Run `python3 /srv/iitmandi-latex/real.py` and `python3 op.py`.\n'
                'Run `sh missing.sh`, `python3 /work/drill/missing.py`, and `node modules/missing.mjs`.\n'
                'Ignore `https://example.com/guide`, `python3 $work/temp.py`, and `python3 -c "print(\'x.py\')"`.\n'
            )
            session = root / 'docs/sessions/example.md'
            session.write_text('Run `python3 op.py`.\n')
            issues = find_guide_issues(root, guides=[guide, session])
            self.assertEqual(
                issues,
                [
                    'deploy/server/README.md: unknown setting COOKIE_NAME',
                    'deploy/server/README.md: unknown setting OVERLEAF_MISSING_FLAG',
                    'deploy/server/README.md: unknown setting OVERLEAF_STALE_IN_TEST',
                    'deploy/server/README.md: broken link nope.md',
                    'deploy/server/README.md: missing repo path services/web/gone.js',
                    'deploy/server/README.md: missing script /srv/iitmandi-latex/operations/gone.py',
                    'deploy/server/README.md: missing script missing.sh',
                    'deploy/server/README.md: missing script /work/drill/missing.py',
                    'deploy/server/README.md: missing script modules/missing.mjs',
                    'docs/sessions/example.md: missing script op.py',
                ],
            )

    def test_checker_handles_empty_hindi_unclosed_long_and_random_inputs(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / 'deploy/server').mkdir(parents=True)
            (root / 'services/web').mkdir(parents=True)
            guide = root / 'deploy/server/README.md'
            ids = {'OVERLEAF_REAL'}

            # Empty file
            guide.write_text('', encoding='utf-8')
            self.assertEqual(find_guide_issues(root, guides=[guide], code_identifiers=ids), [])

            # Hindi / Devanagari text and link target
            (root / 'deploy/server/हिन्दी.md').write_text('मदद', encoding='utf-8')
            guide.write_text(
                'हिंदी निर्देश [पाठ](हिन्दी.md) और `OVERLEAF_REAL` और [गायब](गायब.md)\n',
                encoding='utf-8',
            )
            self.assertEqual(
                find_guide_issues(root, guides=[guide], code_identifiers=ids),
                ['deploy/server/README.md: broken link गायब.md'],
            )

            # Unclosed fence and backtick, plus a 100 KB single line
            guide.write_text('```\nOVERLEAF_OK=1\n`unclosed\n' + ('a' * 100_000) + '\n', encoding='utf-8')
            started = time.monotonic()
            self.assertEqual(find_guide_issues(root, guides=[guide], code_identifiers=ids), [])
            self.assertLess(time.monotonic() - started, 2.0)

            # Deterministic random fuzz text must not raise or backtrack slowly
            rng = random.Random(42)
            alphabet = string.ascii_letters + string.digits + '`[]()/\n_ -:#$"\'\\*='
            for _ in range(20):
                noise = ''.join(rng.choice(alphabet) for _ in range(2000))
                guide.write_text(noise, encoding='utf-8')
                started = time.monotonic()
                find_guide_issues(root, guides=[guide], code_identifiers=ids)
                self.assertLess(time.monotonic() - started, 2.0)


if __name__ == '__main__':
    unittest.main()
