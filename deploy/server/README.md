# LaTeX on the Institute server

Only IIT Mandi LaTeX moves here. The Pi's other apps and deployment branches
are unchanged. The campus address is http://172.19.17.79:8080; SSH uses port
2200 and user `latexiitm_user`. This instance is amd64.

## Pull requests and deployments

Contributions still use pull requests into `staging` in
`AcadSecy/iitmandi-latex-deploy`. The **Server image / Build and check** job
builds amd64 images, compiles every template, starts the server configuration,
and checks login, LDAP rejection, project creation, PDF/ZIP downloads and
compile sandbox isolation. The required check name stays `Build and check`.
The workflow file retains its old `pi-image.yml` path so existing links work.

After checks and review, a merge publishes
`ghcr.io/acadsecy/iitmandi-latex-server:<commit>`. A systemd timer on this server
polls `staging` every minute. It verifies the image's architecture and source
revision, saves the current configuration, installs that commit's compose
files, and waits for `/status`. A failed start restores the previous image,
compile-image alias and configuration. Database migrations are not undone by
an image rollback; take a full backup before schema upgrades.

A maintainer can dispatch the workflow on a candidate branch and explicitly
install its tested commit with `python3 /srv/iitmandi-latex/deploy.py --commit
<40-character-sha>`. Automatic deployment always follows `staging`.

## Installation and migration

1. Ensure the instance has working outgoing internet/DNS and Docker Compose.
2. Create `/srv/iitmandi-latex/{compose,data,deploy,backups}` owned by the deploy
   user. Copy this folder's compose files, `server.env` and replica-set init
   script to `compose/`, and `deploy.py` to `/srv/iitmandi-latex/deploy.py`.
3. Transfer the old `secrets.env`, `ldap.env`, `ldap.cfg` and admin credentials
   over SSH. Keep them private. Keep the invite secret unchanged so existing
   share tokens still decrypt. Set `site-url.env` to the chosen site URL.
4. In `compose/.env`, set `LATEX_DATA=/srv/iitmandi-latex/data`,
   `LATEX_PORT=8080` and the tested `LATEX_IMAGE`. Leave the Docker socket at
   `/var/run/docker.sock`. Do not copy the Pi's private Docker socket setting.
5. Stop writes on the old LaTeX instance. Back up MongoDB with `mongodump
   --oplog --archive --gzip`, the app data, Redis data and all private config.
   Exclude only disposable app `data/compiles`, `data/output`, `data/cache`
   and `tmp`. Never copy a running MongoDB database directory between hosts.
6. Restore app/Redis data with numeric ownership, start `mongo redis ldap`,
   then run `mongorestore --archive --gzip --oplogReplay` against the new
   replica set. Compare collection counts and file checksums before starting
   the app. The Pi's source backup remains available for rollback.
7. Run the deployed image through `deploy.py --commit <sha>`. The legacy
   `iitmandi/texlive-pi:2026.1` compile-image name is intentionally retained:
   existing projects refer to it, but the server's image is native amd64.
8. Run `../pi/smoke-test.py` against port 8080 with the transferred admin and
   LDAP credentials. Test an existing project too. Disable only the Pi's
   LaTeX deploy entry after verifying the new site. Keep other apps running.
9. Install the `.service` and `.timer` files under `/etc/systemd/system`, run
   `systemctl daemon-reload` and enable `iitmandi-latex-deploy.timer`.

`server.env` preserves the existing login policy, quotas and retention.
The app has 8 GiB/8 CPUs, MongoDB 4 GiB with a 2 GiB cache, and four parallel
compiles. Redis retains AOF persistence and has no eviction or memory cap.
MongoDB, Redis and LDAP publish no host ports. Each compile has no network
and sees only its project's files.

## Upload limits

`https://latex.iitmandi.ac.in` goes through the Institute's Apache proxy. It
answers exactly as ModSecurity does with its recommended settings. An upload
must pass every layer, so the smallest limit wins. Measured on 7 December
2026 (#164):

| Layer | Limit | Over the limit |
| --- | --- | --- |
| Upload dialogs in the browser | `MAX_UPLOAD_SIZE` MiB per file | Nothing is sent. The dialog says "*name* exceeds maximum allowed size of 12 MB". |
| Institute proxy | 13,107,200 bytes per request (12.5 MiB) | Apache's 413 page. The project dialog shows only "Upload failed", the editor's "Sorry, something went wrong". |
| App's nginx | `MAX_UPLOAD_SIZE` MiB per request | nginx's 413 page. |
| App | `MAX_UPLOAD_SIZE` MiB per file | "File too large" (nginx refuses first). |

`MAX_UPLOAD_SIZE` is 12, so the largest file the dialogs accept still fits
through the proxy with its form fields (under 1 KiB). At 20, files between
12.5 and 20 MiB passed the browser check and then failed at the proxy with no
reason given. `test_uploadlimit.py` fails if the two drift apart. The same
setting caps files copied with a project and files linked from another
project's output, and a ZIP's unpacked size at six times the limit (72 MiB).
No stored file was over 12 MiB when it was lowered.

The proxy also refuses, with 403, any upload that contains a line starting
with `--` at least as long as the browser's form boundary (ModSecurity rule
200004, "possible unmatched boundary"). Compressed images, PDFs, fonts and
ZIPs contain such a line by chance, whatever their size: 407 of the 4,421
fonts, images and documents (20 KB to 12 MiB) in the app image do, mostly
fonts. The project dialog then shows "Upload failed". The editor's upload
dialog shows "Session Expired. Redirecting to login page", reloads the
project, and the file is not added. Request bodies that are not file uploads
are refused (413) from 131,072 bytes. Only the proxy's administrators (DCS)
can change these.

### Requested proxy change

In the `latex.iitmandi.ac.in` VirtualHost:

```apache
<IfModule security2_module>
    # 21 MiB: a 20 MiB file and its form fields
    SecRequestBodyLimit 22020096
    # binary uploads match the multipart "unmatched boundary" check
    SecRuleRemoveById 200004
</IfModule>
```

Then set `MAX_UPLOAD_SIZE=20` here and `PROXY_REQUEST_LIMIT` in
`test_uploadlimit.py` to 22020096. To check the proxy, logged out, from any
machine (the requests end at the app's static files; nothing is stored):

```
head -c 20967424 /dev/zero > /tmp/upload-check.bin
printf 'one\n--%080d\nthree\n' 0 > /tmp/upload-check.txt
for f in /tmp/upload-check.bin /tmp/upload-check.txt; do
  curl -sS -o /dev/null -w '%{http_code} %header{server}\n' \
    -F "qqfile=@$f" https://latex.iitmandi.ac.in/img/upload-limit-check
done
```

Before the change this prints `413 Apache` and `403 Apache`. After it,
neither answer comes from Apache.

## Operations

```
cd /srv/iitmandi-latex/compose
docker compose ps
docker compose logs --tail=100 sharelatex
systemctl status iitmandi-latex-deploy.timer
journalctl -u iitmandi-latex-deploy.service --no-pager -n 100
cat /srv/iitmandi-latex/deploy/last-success.json
```

For a manual rollback, stop the deployment timer, restore the recorded
configuration backup and previous compile-image alias, then run
`docker compose up -d`. Resume the timer after fixing `staging`; otherwise
it will install the branch head again. Local migration backups are not
off-host disaster recovery: configure the institute's backup destination
before treating this service as production.
