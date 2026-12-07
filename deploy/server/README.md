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
compile-image alias and configuration. When there is no earlier image to
return to, as on the first install where `compose/.env` already names the
candidate, a failed start stops the app container and leaves MongoDB, Redis
and LDAP running. Compose files and `.env` go back to their earlier contents,
files the attempt created are removed, and a compile-image alias that did not
exist before is removed, so the same command can be run again. Database
migrations are not undone by an image rollback; take a full backup before
schema upgrades.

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
