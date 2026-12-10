#!/usr/bin/env python3
"""Helpers for the disposable GitHub App used by the GitHub sync pilot (#50).

  check    validate github-app-manifest.json offline (exit 1 on a problem)
  page     write register-app.html, a page that sends the manifest to GitHub
  convert  turn the code GitHub returns after registration into
           github-app.env (client ID and secret, mode 0600)

Only a person may register the app: open register-app.html in a browser that
is signed in to GitHub and confirm there. Python 3 standard library only.
"""
import argparse
import getpass
import html
import json
import os
import re
import secrets
import sys
import urllib.error
import urllib.parse
import urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
MANIFEST = os.path.join(HERE, 'github-app-manifest.json')
STATE_FILE = os.path.join(HERE, '.register-state')
ENV_FILE = os.path.join(HERE, 'github-app.env')
INFO_FILE = os.path.join(HERE, 'github-app.json')
DEFAULT_SITE = 'http://127.0.0.1:18050'
CALLBACK_PATH = '/user/github-sync/oauth2/callback'
PILOT_PERMISSIONS = {'contents': 'write', 'metadata': 'read'}
API = 'https://api.github.com'


def load_manifest(site=None):
    with open(MANIFEST, encoding='utf-8') as f:
        text = f.read()
    if site and site != DEFAULT_SITE:
        text = text.replace(DEFAULT_SITE, site.rstrip('/'))
    return json.loads(text)


def problems(m, site=DEFAULT_SITE):
    """Return a list of reasons the manifest is not fit for the pilot."""
    out = []
    site = site.rstrip('/')
    if m.get('default_permissions') != PILOT_PERMISSIONS:
        out.append(f"permissions must be exactly {PILOT_PERMISSIONS}, got {m.get('default_permissions')}")
    if m.get('default_events'):
        out.append('no webhook events are needed')
    if 'hook_attributes' in m and m['hook_attributes'].get('active', True):
        out.append('the webhook must stay inactive')
    if m.get('public') is not False:
        out.append('the app must be private (public: false)')
    if m.get('request_oauth_on_install'):
        out.append('request_oauth_on_install must be false: the app links accounts from Settings')
    if m.get('callback_urls') != [site + CALLBACK_PATH]:
        out.append(f'callback_urls must be exactly [{site + CALLBACK_PATH}]')
    for key in ('redirect_url', 'setup_url'):
        if not str(m.get(key, '')).startswith(site + '/'):
            out.append(f'{key} must be on {site}')
    if not m.get('url', '').startswith('https://'):
        out.append('url (homepage) must be an https URL')
    name = m.get('name', '')
    if not name or len(name) > 34:
        out.append('name must be 1 to 34 characters')
    return out


def stack_problems(site):
    """GitHub requires an exact callback match, so the stack must serve the same site URL."""
    with open(os.path.join(HERE, 'compose.yml'), encoding='utf-8') as f:
        m_site = re.search(r'OVERLEAF_SITE_URL:\s*(\S+)', f.read())
    port = os.environ.get('PILOT_PORT', '18050')
    stack_site = re.sub(r'\$\{PILOT_PORT:-\d+\}', port, m_site.group(1)) if m_site else None
    if stack_site != site.rstrip('/'):
        return [f'compose.yml serves the stack at {stack_site}, but the manifest uses {site}']
    return []


def cmd_check(args):
    m = load_manifest(args.site)
    found = problems(m, args.site)
    # The module builds its callback from the site URL; keep them in step.
    src = os.path.join(HERE, '..', '..', '..', 'services', 'web', 'modules', 'github-sync', 'index.mjs')
    if os.path.exists(src):
        with open(src, encoding='utf-8') as f:
            if CALLBACK_PATH not in f.read():
                found.append(f'{CALLBACK_PATH} no longer appears in the module; update the manifest')
    found += stack_problems(args.site)
    for p in found:
        print('FAIL', p)
    if not found:
        perms = ', '.join(f'{k}: {v}' for k, v in sorted(m['default_permissions'].items()))
        print(f'OK manifest fits the pilot ({perms}; callback {m["callback_urls"][0]})')
    return 1 if found else 0


def cmd_page(args):
    name = args.name.strip()
    if 'CHANGEME' in name or not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9 ._-]{0,33}', name):
        sys.exit('give --name: a GitHub-wide unique name of at most 34 characters')
    m = load_manifest(args.site)
    m['name'] = name
    found = problems(m, args.site) + stack_problems(args.site)
    if found:
        sys.exit('manifest problem: ' + '; '.join(found))
    state = secrets.token_urlsafe(16)
    old = os.umask(0o077)
    try:
        with open(STATE_FILE, 'w', encoding='utf-8') as f:
            f.write(state + '\n')
    finally:
        os.umask(old)
    owner = f'organizations/{urllib.parse.quote(args.org)}/' if args.org else ''
    action = f'https://github.com/{owner}settings/apps/new?state={state}'
    body = json.dumps(m, indent=2)
    page = f"""<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8">
<title>Register the disposable GitHub App</title>
<style>body{{font:15px/1.5 system-ui,sans-serif;max-width:46rem;margin:2rem auto;padding:0 1rem}}
pre{{background:#f4f4f4;padding:1rem;overflow:auto}}button{{font-size:1rem;padding:.5rem 1rem}}</style>
</head><body>
<h1>Register the disposable GitHub App</h1>
<p>This sends the manifest below to GitHub. GitHub shows a confirmation page;
nothing is created until you confirm there. The app belongs to
<strong>{html.escape(args.org or 'your personal account')}</strong>.</p>
<pre>{html.escape(body)}</pre>
<form method="post" action="{html.escape(action)}">
<input type="hidden" name="manifest" value="{html.escape(json.dumps(m))}">
<button type="submit">Continue to GitHub</button>
</form>
<p>After you confirm, GitHub opens {html.escape(m['redirect_url'])}?code=...
That page may show "not found": copy the whole address and run
<code>python3 github-app-pilot.py convert</code> within one hour.</p>
</body></html>
"""
    with open(args.out, 'w', encoding='utf-8') as f:
        f.write(page)
    print(f'wrote {args.out}; open it in a browser signed in to GitHub')
    return 0


def cmd_convert(args):
    raw = getpass.getpass('Paste the address GitHub opened (or just the code): ').strip()
    q = dict(urllib.parse.parse_qsl(urllib.parse.urlsplit(raw).query)) if '://' in raw else {'code': raw}
    code = q.get('code', '')
    if not re.fullmatch(r'[A-Za-z0-9_-]{8,128}', code):
        sys.exit('no valid code found')
    if 'state' in q and os.path.exists(STATE_FILE):
        with open(STATE_FILE, encoding='utf-8') as f:
            if not secrets.compare_digest(f.read().strip(), q['state']):
                sys.exit('state does not match the page made here; not converting')
    if os.path.exists(ENV_FILE) and not args.force:
        sys.exit(f'{ENV_FILE} exists; use --force to replace it')
    req = urllib.request.Request(
        f'{API}/app-manifests/{code}/conversions', method='POST', data=b'',
        headers={'Accept': 'application/vnd.github+json',
                 'X-GitHub-Api-Version': '2022-11-28',
                 'User-Agent': 'github-sync-pilot'})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            app = json.load(r)
    except urllib.error.HTTPError as e:
        sys.exit(f'GitHub answered HTTP {e.code}; the code is single-use and lasts one hour')
    perms = app.get('permissions') or {}
    old = os.umask(0o077)
    try:
        with open(ENV_FILE, 'w', encoding='utf-8') as f:
            f.write(f"GITHUB_SYNC_CLIENT_ID={app['client_id']}\n")
            f.write(f"GITHUB_SYNC_CLIENT_SECRET={app['client_secret']}\n")
        with open(INFO_FILE, 'w', encoding='utf-8') as f:
            json.dump({k: app.get(k) for k in ('id', 'slug', 'name', 'html_url')}
                      | {'owner': (app.get('owner') or {}).get('login'), 'permissions': perms,
                         'events': app.get('events')}, f, indent=2)
    finally:
        os.umask(old)
    # The private key and webhook secret are not needed by the pilot and are
    # not written anywhere. Generate a key in the app settings if ever needed.
    if os.path.exists(STATE_FILE):
        os.remove(STATE_FILE)
    print(f"wrote {ENV_FILE} (mode 0600) and {INFO_FILE}")
    print(f"app: {app.get('slug')} (id {app.get('id')}), owner {(app.get('owner') or {}).get('login')}")
    print(f"permissions: {perms}")
    if perms != PILOT_PERMISSIONS:
        print('WARNING: permissions differ from the pilot manifest; review the app before installing')
    print(f"next: install it on the test repository only: https://github.com/apps/{app.get('slug')}/installations/new")
    return 0


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--site', default=DEFAULT_SITE, help=f'site URL of the pilot stack (default {DEFAULT_SITE})')
    sub = ap.add_subparsers(dest='cmd', required=True)
    sub.add_parser('check')
    p = sub.add_parser('page')
    p.add_argument('--name', required=True, help='unique app name, at most 34 characters')
    p.add_argument('--org', help='register under this organization instead of your account')
    p.add_argument('--out', default=os.path.join(HERE, 'register-app.html'))
    c = sub.add_parser('convert')
    c.add_argument('--force', action='store_true')
    args = ap.parse_args()
    return {'check': cmd_check, 'page': cmd_page, 'convert': cmd_convert}[args.cmd](args)


if __name__ == '__main__':
    sys.exit(main())
