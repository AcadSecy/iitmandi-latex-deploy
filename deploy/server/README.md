# LaTeX on the Institute server

Only IIT Mandi LaTeX moves here. The Pi's other apps and deployment branches
are unchanged. The campus address is http://172.19.17.79:8080; SSH uses port
2200 and user `latexiitm_user`. This instance is amd64.

## HTTPS

The Institute proxy, run by DCS, terminates TLS and forwards plain HTTP with
`X-Forwarded-Proto`. While `OVERLEAF_BEHIND_PROXY=true`, the image's nginx adds
`Strict-Transport-Security: max-age=31536000` to responses for requests
forwarded with `X-Forwarded-Proto: https`. It has no `includeSubDomains` or
`preload`, because other hosts share the parent domain. Plain HTTP requests,
such as the deployer's `/status` checks, get no header. The host's
`compose/origin-http.conf` passes the proxy's `X-Forwarded-Proto` on to that
nginx, so it needs no change. Browsers that have seen the header refuse plain
HTTP to this host name for a year. Removing the header does not undo that:
send `max-age=0` over HTTPS instead.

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
compile-image alias and configuration. When there is no earlier image to
return to, as on the first install where `compose/.env` already names the
candidate, a failed start stops the app container and leaves MongoDB, Redis
and LDAP running. Compose files and `.env` go back to their earlier contents,
files the attempt created are removed, and a compile-image alias that did not
exist before is removed, so the same command can be run again. Database
migrations are not undone by an image rollback; take a full backup before
schema upgrades.

Each deployment interrupts everyone signed in. The old container closes the
site, sends open editors to the Maintenance page after about 15 seconds,
writes their edits to MongoDB and stops; pages then fail until the new
container answers, about 40 seconds after the stop on a quiet server and over
3 minutes when the server is busy. Text is
kept, but a compile in progress is lost, compiles can fail for up to half a
minute more, and users have to reload the page themselves.
[`doc/testing/deploy-interruption-119.md`](../../doc/testing/deploy-interruption-119.md)
has the measurements and a proposed deployment window.

Before it changes `compose/`, each deployment attempt copies it to
`/srv/iitmandi-latex/deploy/before-<date>-<time>-<suffix>/compose`. These
copies are not pruned automatically. `last-success.json` records, as
`config_backup`, the copy taken before the current image went live.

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
   `LATEX_PORT` can be another port or `ADDRESS:PORT`. `deploy.py` asks Docker
   which TCP ports the app publishes and checks `/status` on each one: on
   127.0.0.1 for a port open on every address, otherwise on the bound address.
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

## Request methods

The Institute proxy answers every PUT and DELETE request with Apache's own 403
page ("You don't have permission to access this resource"), whatever the path,
so they never reach the app. Checked on 10 December 2026, logged out, through
the public address: PUT and DELETE to `/img/method-check` and to a made-up
project's `/users/` route got `403 Apache`, a GET and a POST got answers from
the app's nginx. DCS cannot change this rule.

The app uses PUT or DELETE to change a collaborator's role, remove a
collaborator, revoke an invitation, delete a file or folder, delete a comment,
restore from the trash, unarchive, delete a project, tag or notification, and
clear cached PDF files. With `METHOD_OVERRIDE=true` in `server.env` the browser
sends these as POST with the method in a query parameter, for example
`POST /project/ID/users/ID?_method=DELETE`, and the proxy lets them through.
`MethodOverride.mjs` in the web service restores the method before routing, so
the CSRF check, login and permission checks are the same as for the PUT or
DELETE. It rewrites only POST, and only to PUT or DELETE.

To check the proxy from any machine (logged out, nothing is stored):

```
u=https://latex.iitmandi.ac.in/img/method-check
for m in PUT DELETE; do
  curl -sS -o /dev/null -w "$m %{http_code} %header{server}\n" -X $m "$u"
  curl -sS -o /dev/null -w "POST _method=$m %{http_code} %header{server}\n" \
    -X POST "$u?_method=$m"
done
```

Today the plain PUT and DELETE print `403 Apache` and the POST lines
`404 nginx/...`. If the proxy ever allows PUT and DELETE, `METHOD_OVERRIDE`
can be removed; the server still accepts both forms.

## Rollback limits

Measured in a rehearsal on a disposable copy of this configuration
([record](../../docs/rollback-rehearsal.md)):

- An image rollback leaves the database as the newer release left it. Before
  relying on one, check that both commits ship the same migrations and
  MongoDB image. This must print nothing:

  ```
  git diff --name-only <previous> <candidate> -- tools/migrations deploy/server/docker-compose.yml
  ```

  Otherwise restore the backup taken before the deployment, which loses the
  writes made since.
- `deploy.py --commit` needs ghcr.io and GitHub even when the image is still
  on the host. Without them it stops with "candidate image has not been
  published" and changes nothing. Then roll back by hand as described under
  Operations, copying back only the files listed there: copying the whole
  recorded backup also reverts anything edited in `compose/` after that
  deployment, such as `docker-compose.override.yml`.
- `/status` answers before the compile service listens. The compile service
  answered 4 to 42 seconds later; compiles in that window fail ("failed to
  make request to CLSI" in the web log). Wait for a successful compile
  before announcing that the site is back.

## Operations

```
cd /srv/iitmandi-latex/compose
docker compose ps
docker compose logs --tail=100 sharelatex
systemctl status iitmandi-latex-deploy.timer
journalctl -u iitmandi-latex-deploy.service --no-pager -n 100
cat /srv/iitmandi-latex/deploy/last-success.json
```

The app needs MongoDB as the writable primary of its replica set. `docker
compose up` starts the app only after MongoDB's health check passes, and waits
about two minutes (a 30-second start period, then 10 failed checks 10 seconds
apart). If MongoDB never gets there, `deploy.py` fails with the check's
reason, for example that the replica set was never initiated and the command
that initiates it. To see the reason directly:

```
docker inspect -f '{{range .State.Health.Log}}{{.Output}}{{end}}' iitmandi-latex-mongo
```

After fixing it, wait until `docker compose ps mongo` shows `healthy` (the
next check, within 10 seconds) before deploying again; the timer retries a
failed deployment every minute.

After a reboot Docker starts the containers without that ordering. The app's
own start-up check then fails until MongoDB has a primary, and Docker restarts
the app until it passes.

For a manual rollback, place a hold first, then install the previous
commit, the tag of `previous_image` in `last-success.json`:

```
python3 /srv/iitmandi-latex/deploy.py --hold "reason and who to ask"
python3 /srv/iitmandi-latex/deploy.py --commit <previous 40-character sha>
```

The hold is the file `/srv/iitmandi-latex/deploy/hold`, which records when
and why it was placed. While it exists, the service's `ConditionPathExists`
skips every timer run (`systemctl status iitmandi-latex-deploy.service`
shows the unmet condition), and `deploy.py` without `--commit` does not
follow `staging`. A reboot, re-enabling the timer or a rollback to a commit
whose `deploy.py` predates `--hold` does not lift it. `--commit` still
deploys during a hold and, if a timer run is deploying, waits for it to
finish.

`--commit` needs ghcr.io, GitHub and 15 GiB free; without them it stops
before it changes `compose/`. Then roll back by hand while the hold is in
place, if the previous app and compile images are still on the host: copy
`docker-compose.yml`, `server.env` and `mongodb-init-replica-set.js` back
from the `config_backup` in `last-success.json`, set `LATEX_IMAGE` in
`compose/.env` to `previous_image`, tag the image in the previous image's
`org.iitmandi.compile-image` label as the `TEX_LIVE_DOCKER_IMAGE` of
`server.env`, and run `docker compose up -d` in `compose/`.

After `staging` is fixed, run `deploy.py --resume`, or delete the hold file
if the installed `deploy.py` predates `--resume`. The next timer run, within
two minutes, installs the `staging` head. If the timer was also disabled,
run `systemctl enable --now iitmandi-latex-deploy.timer`; its first run is
two to three minutes later. The hold condition is in the service file and
that first run in the timer file, so after updating either repeat step 9 of
the installation.

Local migration backups are not off-host disaster recovery: configure the
institute's backup destination before treating this service as production.
