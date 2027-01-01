# LaTeX on the Institute server

Only IIT Mandi LaTeX moves here. The Pi's other apps and deployment branches
are unchanged. The server's address, SSH port and login are
not in this public repository: ask the maintainers. This instance is amd64.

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

The timer installs a new `staging` within about a minute, at any hour, unless
you give it a limit. The Institute server installs only while fewer than 3
people have a project open, at any hour (owner's decision, 25 December 2026):

```
python3 /srv/iitmandi-latex/deploy.py --fewer-than 3
```

Each person counts once, however many tabs they have; someone who came by a
link without signing in counts per tab. People who are only on the project list
are not counted. The number is looked at before the download and again right
before the change. While it is too high the update waits and the timer's log
says so (`journalctl -u iitmandi-latex-deploy.service`), with the number and no
names. If the people cannot be counted, nothing is installed and the run fails.
If the app is down, nobody is in it, so an update goes ahead. `--commit` deploys
all the same. The number is kept in `/srv/iitmandi-latex/deploy/fewer-than` and
stays through updates; `--fewer-than any` removes it. A rollback to a commit
whose `deploy.py` predates `--fewer-than` ignores it: place a hold there, as
below.

Hours can be set as well, or instead; an update then waits for both:

```
python3 /srv/iitmandi-latex/deploy.py --hours 03:00-06:00
```

The times are India time, whatever the server's own zone is, and they can pass
midnight (`23:00-05:00`). A merge outside them waits; the timer's log says so
(`journalctl -u iitmandi-latex-deploy.service`). An installation that has
begun is finished. `--commit` deploys at any hour, for an urgent fix or a
rollback. The hours are kept in `/srv/iitmandi-latex/deploy/hours` and stay
through updates; `--hours any` removes them. The nightly backup starts at 03:15
IST and holds the same lock, so an update that is due then waits for it. A
rollback to a commit whose `deploy.py` predates `--hours` ignores them: place a
hold there, as below.

Before it changes `compose/`, each deployment attempt copies it to
`/srv/iitmandi-latex/deploy/before-<date>-<time>-<suffix>/compose`. Each copy
holds `secrets.env` and `ldap.env` too, so after making one the deployment
deletes all but the newest 14. `last-success.json` records, as
`config_backup`, the copy taken before the current image went live; that copy
is kept however old it is.

While an attempt runs, `deploy/attempt.json` names its copy. If a power cut or
`systemctl stop` cuts the attempt off, the next run first puts that copy back,
so that the version from before the attempt is still the one to fall back to.

A candidate whose app keeps restarting (at least 3 restarts) fails after 3
minutes, with the app's last log lines, instead of after the full 15-minute
wait for `/status`. After a reboot the app also restarts a few times until
MongoDB has a primary; that normally ends well within those 3 minutes.

The app writes its logs inside its container. Before `deploy.py` replaces the
container, or goes back to the version before, it copies them to
`/srv/iitmandi-latex/deploy/logs/<UTC time>-update` or `-rollback`, for 14 days
and at most 500 MiB, readable only by the server's own user. A copy that fails
is reported in the journal and does not stop the update. The copies are not
part of the backup.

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
   `LATEX_PORT=8080` and the tested `LATEX_IMAGE`. If the machine has fewer
   than 8 CPUs, also set `LATEX_APP_CPUS` to its CPU count or lower: the
   default is 8, and Docker refuses a limit above the machine's CPU count.
   Leave the Docker socket at `/var/run/docker.sock`. Do not copy the Pi's
   private Docker socket setting.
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
The app has 8 GiB/8 CPUs (default `LATEX_APP_CPUS=8`; lower it in
`compose/.env` on a smaller host), MongoDB 4 GiB with a 2 GiB cache, and four
parallel compiles (`COMPILE_QUEUE_SLOTS` in `server.env`). The Institute server also
runs the capacity override in `operations/capacity.override.yml`, installed as
`compose/docker-compose.override.yml`, which raises that to 32; see the
[operations README](operations/README.md). Redis retains AOF persistence and
has no eviction or memory cap.
MongoDB, Redis and LDAP publish no host ports. Each compile has no network
and sees only its project's files.

## Password resets

IIT Mandi passwords are managed by DCS, so the app does not reset them.
`OVERLEAF_PASSWORD_RESET_URL` in `server.env` points **Forgot your password?**
and the wrong-password hint at the DCS page, and `/user/password/reset`
redirects there. The login support text says that DCS manages the passwords.
The address must start with `https://`, or the app refuses to start. Remove
the setting to bring back the app's own reset page, which sends a reset
email and so needs a mail server.

## Sending email

Without a mail server the app sends no email: people who are invited see the
invitation only after they sign in, and **Report a problem** opens the
reporter's own mail program. To switch email on, the server needs one mail
address and its login. Nothing of it goes into this repository or a chat.

1. **Get the login.** For a Google Workspace address, turn on 2-Step
   Verification for that account and make an app password (Google account,
   Security, App passwords; the Workspace administrator can forbid them). Type
   it without the spaces that Google shows. The Institute's own relay works the
   same way with the host, port and login that DCS gives.
2. **Check it before touching the app**, with
   [`smtp-check.mjs`](operations/smtp-check.mjs) as described in the
   [operations README](operations/README.md#mail-relay-check). Its `smtp.env`
   takes the values below **without** quotes.
3. **Add these lines to `compose/secrets.env`** (mode 0600; deployments keep
   it), with the password in single quotes, since Compose changes an unquoted
   one that holds `$` or ` #`:

   | Setting | Google Workspace address | Notes |
   | --- | --- | --- |
   | `OVERLEAF_EMAIL_FROM_ADDRESS` | `'IIT Mandi LaTeX <ADDRESS>'` | the same address as the login; Google replaces any other |
   | `OVERLEAF_EMAIL_REPLY_TO` | the mailbox that people may answer to | leave out if nobody reads one; invitations are answered to the project's owner |
   | `OVERLEAF_EMAIL_SMTP_HOST` | `smtp.gmail.com` | |
   | `OVERLEAF_EMAIL_SMTP_PORT` | `587` | port 25 is blocked from this server |
   | `OVERLEAF_EMAIL_SMTP_SECURE` | `false` | `false` with 587 (STARTTLS), `true` with 465 |
   | `OVERLEAF_EMAIL_SMTP_NAME` | `latex.iitmandi.ac.in` | |
   | `OVERLEAF_EMAIL_SMTP_USER` | the address | |
   | `OVERLEAF_EMAIL_SMTP_PASS` | `'APP PASSWORD'` | |

4. **Set the support mailbox**, `OVERLEAF_ADMIN_EMAIL`, in
   `compose/site-url.env`. Problem reports go there and most emails name it.
   Until it is a real mailbox, reports are lost.
5. **Recreate only the `sharelatex` container** under the deployment lock, at a
   quiet time, since that interrupts everyone who is editing.
6. **Test it:** as an administrator open `/launchpad` and send a test email. If
   it fails, the page says what the mail server answered. Then invite a second
   address to a test project and send one problem report.

The password is only sent over an encrypted connection. A relay on a trusted
network that offers none needs `OVERLEAF_EMAIL_SMTP_IGNORE_TLS=true`.

A mail server that is down or slow does not stop sharing, a change of owner,
settings or the deletion of an account: these are done at once, and an email
that could not be sent is logged in `/var/log/overleaf/web.log` as `error
sending message`. It is not sent again; the owner of a project can use
**Resend** for an invitation. Pages that exist to send an email say that it
failed, after 20 seconds at most for each silence of the mail server. One
person can cause 100 user-triggered emails (such as invitations) in three hours. Google allows 2,000
messages a day from one Workspace address
([limits](https://knowledge.workspace.google.com/admin/gmail/send-email-from-a-printer-scanner-or-app)).

To switch email off again, take the lines out and recreate the container.

## Google sign-in

People sign in with their IIT Mandi Google account instead of LDAP once the
host has `compose/google-signin.env`. Without that file nothing changes, so
the release can be deployed first and switched on later.

The app needs only the name and email address of the person. In the Google
Cloud console, with an Institute account:

1. Create a project, then **Google Auth Platform › Branding**: app name
   `IIT Mandi LaTeX`, a support address, authorised domain `iitmandi.ac.in`.
2. **Audience:** `Internal` if both mail domains are in one Workspace
   organisation, otherwise `External`, published to production. The scopes
   used (`openid`, `email`, `profile`) are not sensitive.
3. **Clients › Create client › Web application**, with the authorised redirect
   URI `https://latex.iitmandi.ac.in/oidc/login/callback`.

The app container must reach `oauth2.googleapis.com` and
`openidconnect.googleapis.com` over HTTPS. Check before switching:

```
docker compose exec sharelatex curl -sS -m 10 -o /dev/null -w '%{http_code}\n' https://oauth2.googleapis.com/token
docker compose exec sharelatex curl -sS -m 10 -o /dev/null -w '%{http_code}\n' https://openidconnect.googleapis.com/v1/userinfo
```

Any HTTP code is fine; a timeout is not. `OVERLEAF_SITE_URL` must be the public
`https://` address, because Google compares the redirect URI exactly.

To switch on, copy [`google-signin.env.example`](google-signin.env.example) to
`compose/google-signin.env` (mode 0600), fill in the client ID and secret, and
recreate only the `sharelatex` container under the deployment lock. To go back,
remove the file and recreate the container again. If campus LDAP is used then,
it refuses accounts made through Google until they are linked to a directory
identity by hand.

- Only verified addresses in `OVERLEAF_OIDC_ALLOWED_EMAIL_DOMAINS` may sign in,
  checked every time. The first sign-in makes the account. The account must
  also belong to a Google Workspace of these domains (`hd`): a personal Google
  account made on an Institute address is refused.
- An existing account with the same email is linked and keeps its projects and
  admin rights. Unless it is an administrator's, its app password is removed
  and its open sessions end. While Google sign-in is on, people cannot change
  their email in the app to an address in these domains. After that Google's account ID decides, not the email. If the
  address later belongs to another Google account, sign-in is refused until an
  administrator has checked who owns the projects.
- Accounts with an app password, such as the administrators', still sign in
  at `/login?local=1`, which no page links to. Keep one tested administrator
  password: it is the way in if Google cannot be reached.
- With `OVERLEAF_OIDC_AUTO_LOGIN=true` the login page goes on to Google by
  itself, without the account chooser. It waits for a click after a log out and
  after a refused sign-in.
- An account whose email is stored with capital letters is refused until the
  stored address is put in lower case.
- LDAP accounts whose stored email is not their Google address get a new, empty
  account. Compare the addresses before switching.
- The Institute proxy answers 403 to Google's usual return address, because its
  `scope` value contains `userinfo.profile`, which looks like a system file.
  `OVERLEAF_OIDC_RESPONSE_TYPE=code id_token` keeps the answer in the browser,
  and a small page passes on only the code. `OVERLEAF_OIDC_RESPONSE_MODE` alone
  does not: Google ignores it after its consent screen. If sign-in fails there,
  `OVERLEAF_OIDC_SCOPE=email` also gets past the proxy, but without names.

### Back into an administrator's account

While Google sign-in is on, an administrator with an app password signs in at
`/login?local=1`, also when Google cannot be reached. If the password is lost
(rehearsed with Google sign-in on a throwaway copy, 25 December 2026):

1. On the host, for an existing or a new administrator:

   ```
   docker exec -w /overleaf/services/web iitmandi-latex \
     node modules/server-ce-scripts/scripts/create-user.mjs --admin --email=ADDRESS
   ```

   It prints a link that works once, for seven days. Treat the output as a
   password. **Always give `--admin`:** without it the command takes the
   administrator rights of that account away.
2. Open the link, set a password, then open `/admin`. The old password no longer
   works. An administrator who uses Google keeps Google sign-in as well.

Another administrator can do the same without the host: Admin, Manage Users,
send the activation email, or copy the link from the user's information. If
nobody can sign in, set `isAdmin` in the database, as in
[`deploy/pi/README.md`](../pi/README.md) but in the container
`iitmandi-latex-mongo`; it counts from the person's next sign-in.

`bash deploy/server/google-signin-test/run.sh IMAGE` checks all this end to end
against a stand-in for Google; CI runs it on each built image.

## Campus LDAP alongside test login

The optional campus LDAP profile adds an **IIT Mandi account** choice to the
existing login form. The **Existing test or local account** choice continues
to use the local test directory and app passwords. Leave the current
`compose/ldap.env` in place.

Ask DCS for an LDAPS or StartTLS endpoint reachable from the app container,
its CA if needed, and the search access to read `entryUUID`, `mail`,
`givenName` and `sn` in the eligible directory branches. The campus strategy
verifies the server certificate and hostname. The host at
`users.iitmandi.ac.in` accepted TCP on 389 on 2026-11-25, but rejected StartTLS
and timed out on 636 from the production container.

Once DCS supplies these settings, install a private copy of
[`campus-ldap.env.example`](campus-ldap.env.example) as
`compose/campus-ldap.env`. If DCS uses a private CA, use a read-only mount for
the CA certificate and set the corresponding container path in the profile.
After the application version with this provider is deployed, recreate only
the `sharelatex` container under the deployment lock. An invalid profile does
not stop the app: campus sign-in stays off, the login form shows no account
type choice, and the web log has the line `error setting up passport in
modules`. Check for it after each change to the profile:

```
docker compose exec sharelatex grep -c 'error setting up passport in modules' /var/log/overleaf/web.log
```

Use a DCS-approved test account to verify campus login and the existing
synthetic or pilot account to verify test login. Run the local config and
identity policy checks with `node --test deploy/server/test-campus-ldap.mjs`.

A campus sign-in that fails because the directory cannot be reached, closes
the connection, does not answer within 5 seconds, presents a certificate
that fails verification or holds more than one entry for the name is logged
in the web log as `Campus LDAP sign-in failed`, with only the status and the
error's name and code (`errorName`, `errorCode`). The user sees the same
message as for a wrong password. A refused search account comes back
from the directory as invalid credentials, exactly like a wrong user
password, so it is not logged: if every campus sign-in is refused, check the
search account with DCS.

`bash deploy/server/campus-ldap-test/run.sh IMAGE` checks sign-in end to end
in a disposable stack with no published ports and no outside network: the
image with `server.env`, a test directory made by `ldap-users.sh`, and a
synthetic campus directory that serves LDAPS with a test CA. It runs the same
database with campus LDAP off, on, and removed again, then searches every log
for the run's passwords and credentials. CI runs it on each built image. It
covers first sign-in and sign-in again by `entryUUID`, refused addresses held
by other accounts, directory outages and certificate failures without local
fallback, no admin rights from the campus directory, malformed entries and
parallel first sign-ins.

An existing account with the same email keeps its current credentials and
projects. The campus provider refuses it until account ownership has been
verified and the directory identity linked through a reviewed migration.
New campus accounts require a single verified institute directory email and
its immutable `entryUUID`. A campus account is found by `entryUUID`, so it
still signs in after the directory changes its email; it keeps its stored
address. If the Institute reassigns an address, the new holder is refused
until the account and directory identity are reconciled. An address held by
another account in a different letter case is refused the same way.
Parallel first sign-ins make one account: the unique email indexes and the
unique `campusLdapId_1` index refuse the others, which are asked to try
again. The web migration `20261207120000_create-users-campus-ldap-id-index`
creates `campusLdapId_1` when the app starts. It covers only accounts whose
`campusLdapId` is a string, so other accounts are not affected. Keep the
existing test directory's allowlist as-is during the pilot.

For rollback, remove `compose/campus-ldap.env` (or comment out
`OVERLEAF_CAMPUS_LDAP_URL` in it), then recreate only the `sharelatex`
container under the deployment lock. Campus sign-in is on whenever
`OVERLEAF_CAMPUS_LDAP_URL` is set; there is no separate switch. After the
login form no longer offers the account type choice, campus accounts cannot
sign in another way. Once any campus account exists, keep an application
image with the account separation checks: an older image does not keep
them apart from the test directory and local passwords. The
`campusLdapId_1` index can stay.

## Git access

Git access lets people clone, pull and push projects with a Git token. It is
switched **off** by default. While it is off, no Git container runs, no Git
image is pulled, `/git/` answers 404, and the Compose command is unchanged.

### Switch on

The installed commit must include `git-access.yml` and a signed
`<commit>-git` image published from `staging`. Run:

```
python3 /srv/iitmandi-latex/deploy.py --git on
```

This pulls the matching `<commit>-git` image, verifies that it is `amd64`,
built from the same commit, and signed by the `staging` build, copies
`git-access.yml`, names it in `COMPOSE_FILE` in `compose/.env`, starts
`sharelatex` and `git`, and waits for `/status` and the `git` health check. It
interrupts everyone signed in, like a deployment.

The `git` container shares only the internal `git` network with `sharelatex`.
It has no published port and cannot reach MongoDB, Redis, the host or the
internet. It does not read `secrets.env`. Optional `GIT_SITE_URL` and
`GIT_SUPPORT_EMAIL` lines in `compose/.env` set the address and contact shown
in Git error messages.

While Git access is on, `deploy.py` pulls, checks and rolls back both images
together. If a rollback moves to an older commit that has no `git-access.yml`,
`deploy.py` turns Git access off for that commit and turns it back on once a
newer commit is installed.

### Check

```
cd /srv/iitmandi-latex/compose
docker compose ps git
docker inspect -f '{{.State.Health.Status}}' iitmandi-latex-git
docker compose logs --tail=50 git
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/git/health_check
curl -sS -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8080/git/000000000000000000000000
```

The container must show `healthy`. `/git/health_check` must return `404`, and
the made-up project ID must return `401`. nginx uses the `without_user` log
format so a token typed as a Basic Auth username is not written to the access
log.

With Docker available, run the full end-to-end check:

```
bash deploy/server/git-access-test/run.sh IMAGE
```

Then test once with a real account: generate a token in account settings,
clone a project, pull, push a change, and confirm the change appears in the
project's history under that person's name. Before announcing Git access to
students, also test a push through the Institute proxy: the proxy caps single
requests at 12.5 MiB unless raised (see [Upload limits](#upload-limits)).

### Switch off

```
python3 /srv/iitmandi-latex/deploy.py --git off
```

This removes `git-access.yml` from `COMPOSE_FILE` and runs
`docker compose up -d --remove-orphans`, which removes the `git` container and
recreates `sharelatex` without `GIT_BRIDGE_ENABLED`. It keeps
`/srv/iitmandi-latex/data/git-bridge` on disk. It interrupts everyone signed
in, like a deployment.

### Disk use and clean-up of idle repositories

The Git service stores a cached repository per accessed project under
`/srv/iitmandi-latex/data/git-bridge`, plus its SQLite index in
`.wlgb/wlgb.db`. Check disk use with:

```
du -sh /srv/iitmandi-latex/data/git-bridge
du -sh /srv/iitmandi-latex/data/git-bridge/* | sort -h | tail -n 20
```

Automatic eviction is off because `swapStore` uses the default `noop` mode.
Only `git gc` runs hourly on recently pushed projects, and expired projects
are deleted when the web app expires them.

Do **not** delete a project directory while its row stays in `.wlgb/wlgb.db`:
the Git service expects that directory to exist and will fail for that project.
To remove idle repositories (for example, untouched for 30 days), stop `git`,
delete their rows from SQLite and their directories, then start `git` again:

```
cd /srv/iitmandi-latex/compose
docker compose stop git
find /srv/iitmandi-latex/data/git-bridge -mindepth 1 -maxdepth 1 -type d ! -name .wlgb -mtime +30 -printf '%f\n'
```

For each listed project ID (24 hex characters), remove its row and folder:

```
docker compose run --rm --no-deps --entrypoint sh git -c \
  'sqlite3 /data/git-bridge/.wlgb/wlgb.db "DELETE FROM url_index_store WHERE project_name=\"ID\"; DELETE FROM projects WHERE name=\"ID\";" && rm -rf "/data/git-bridge/ID"'
docker compose start git
```

To clear the whole cache instead, stop `git`, remove everything inside
`/srv/iitmandi-latex/data/git-bridge`, and start `git` again. Any project
cloned, pulled or pushed later is rebuilt from the app's history.

### Backups

`/srv/iitmandi-latex/data/git-bridge` is **not** in `operations/backup.py`.
It is only a cache rebuilt on demand from MongoDB and the project history,
both of which are in the backup. Users' Git tokens are stored in MongoDB
(`oauthAccessTokens`), so tokens are in the backup.

## GitHub sync

The `github-sync` module lets a user link a GitHub account, import a
repository as a project, export a project to a new repository, and merge
changes both ways. It is off: the versioned `server.env` sets
`GITHUB_SYNC_ENABLED=false`, and the module also stays off while the client
ID or secret is missing.

Behind the Institute proxy (checked on 21 December 2026 by
`modules/github-sync/test/unit/ProxyRequests.test.mjs`), every browser
request of the module goes through the JSON helpers: unlinking is sent as a
POST with `_method=DELETE`, and a commit message, description or branch name
containing `${...}` or `$(...)` is base64-encoded. Its request bodies are a
few hundred bytes, far under the proxy's 128 KiB cap. From the server the
module calls only `github.com` (sign-in), `api.github.com` (file contents
with the raw media type, trees, commits, refs) and `codeload.github.com`
(repository archives, through a redirect from the API). The server reaches
all three. The module never uses GitHub's `*.githubusercontent.com` content
hosts, which time out from the server since 20 December 2026.

To turn it on:

1. As the AcadSecy GitHub account, register a GitHub App (preferred: its
   permissions can be limited to chosen repositories, see
   [the review](../../doc/testing/github-sync-50.md)) or an OAuth App. Set
   the callback URL to exactly
   `https://latex.iitmandi.ac.in/user/github-sync/oauth2/callback`: GitHub
   accepts only an exact match, and the module builds it from
   `OVERLEAF_SITE_URL`.
2. Add the values to the host-only `compose/site-url.env`, which Compose
   reads after `server.env`, so its values win. Never put them in this
   repository or in a chat:

   ```
   GITHUB_SYNC_ENABLED=true
   GITHUB_SYNC_CLIENT_ID=<client ID>
   GITHUB_SYNC_CLIENT_SECRET=<client secret>
   GITHUB_TOKEN_CIPHER_PASSWORD=<output of: openssl rand -base64 32>
   ```

   The cipher password encrypts each user's GitHub token in MongoDB.
   Without it the module creates a key file in the app's data volume, so the
   key would sit next to the database in every backup. Keep a copy of the
   password with the other private settings: if it is lost or changed, the
   stored tokens cannot be decrypted and users have to link GitHub again.
3. Recreate only the `sharelatex` container under the deployment lock, as
   for campus LDAP above.
4. Before announcing it, test linking, import, export, merge and unlinking
   with a test account and a disposable repository, first on a disposable
   stack ([pilot steps](../../doc/testing/github-sync-pilot/README.md)) and
   then once on the live site.

To turn it off again, set `GITHUB_SYNC_ENABLED=false` in `site-url.env` and
recreate the container. Stored tokens stay encrypted in MongoDB; to cut off
access, revoke the app's tokens on GitHub as well.

## Handwriting to LaTeX

The editor's **Handwriting to LaTeX** panel sends pen strokes, or the grey
pixels of the part of a photo that the user picked, to a reader inside the app
container (`server-ce/runit/handwriting-overleaf`, port 3067, this container
only). Nothing leaves the server, no image file is opened on it, and the
drawings are neither stored nor logged. The image already holds the model and
its packages, about 290 MB in `/opt/handwriting`; nothing is downloaded when it
starts. What it can and cannot read:
[`doc/testing/math-recognition-131.md`](../../doc/testing/math-recognition-131.md).

It is off. To turn it on, add this to `compose/site-url.env` on the server,
which deployments keep, and recreate the app container (this interrupts
everyone signed in, like a deployment):

```
HANDWRITING_ENABLED=true
```

```bash
cd /srv/iitmandi-latex/compose && docker compose up -d sharelatex
docker compose exec sharelatex curl -s http://127.0.0.1:3067/health   # {"ok": true}
docker compose exec sharelatex tail /var/log/overleaf/handwriting.log
```

Then open a project, press the handwriting button in the editor toolbar of a
`.tex` file, write `x^2 + 1`, and photograph a written formula under **Photo**.
Turning it off is the same with `HANDWRITING_ENABLED=false`: the button goes
and the reader stops. While it is on it uses 350 to 700 MB of the app
container's 8 GB and at most two CPUs, for one drawing at a time.

The model is InkTeX v4-Mini by Oscar Laredo, under
[CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/): free for
non-commercial use, with credit (`/opt/handwriting/NOTICE`). `/opt/handwriting`
also holds PP-OCRv6 small (PaddleOCR / Baidu via RapidOCR, Apache-2.0) and the
wordfreq English list (Robyn Speer, CC BY-SA 4.0) for whole handwritten pages;
all three are credited on `/license` and in `CREDITS.md`. Turn it on only if
that suits the Institute. To use another reader, set `HANDWRITING_RECOGNIZER_URL`
to an address that answers `POST {"strokes": …}` and `{"picture": …}` as
`services/web/modules/handwriting-input/recognizer/server.py` does; the one in
the image then stays idle.

Set `PROFILE_PHOTO_ENABLED=false` in `server.env` to turn off account photos.
Recreate the `sharelatex` container. Deleting an account still removes its photo.

## Landing page

`LANDING_PAGE_ENABLED=true` in `server.env` shows a page about the platform at
the site's address to people who are not logged in. People who are logged in
still go to their projects, and every other address asks for a login as before.
Set it to `false` and recreate the `sharelatex` container to send visitors
straight to the login page again. How the page is made:
`services/web/modules/landing-page/README.md`.

## Login limits behind the proxy

All traffic through `https://latex.iitmandi.ac.in` currently reaches the app
from a single Institute proxy address because `OVERLEAF_TRUSTED_PROXY_IPS` is
unset (`loopback` only). Without a per-user key, the `overleaf-login` and
`can-skip-captcha` limiters (20 requests per 60 seconds) would share one bucket
across everyone on campus and block a cohort signing in together (#138 G3).

`OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL=true` in `server.env` keys those limiters
by the submitted email/username (falling back to the client IP when none is
given). The existing per-email login limiter (10 attempts per 120 seconds) and
captcha checks remain unchanged. With the same setting, the pages that set a
password allow 6 tries a minute for each link or email address and 300 a minute
for everyone, instead of 6 for the whole campus, and invitations to projects
count for each person who sends them (100 in 10 minutes). This is an app-side mitigation only: once DCS
provides the trusted proxy IP(s) and proxy access logs, configure
`OVERLEAF_TRUSTED_PROXY_IPS` and remove or set
`OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL=false` so per-IP rate limits, web logs,
and login audit logs (`lastLoginIp`) distinguish users.

## Upload limits

To change one person's storage limit, open Admin › Manage Users › Update. Leave the field blank for the site default, or enter 0 for no limit.
On the server, `node modules/storage-quota/scripts/set-storage-quota.mjs --email=EMAIL` shows the limit. Add `--mb=2000`, `--unlimited` or `--default` to change it.

`https://latex.iitmandi.ac.in` goes through the Institute's Apache proxy. It
answers exactly as ModSecurity does with its recommended settings. Single HTTP
requests are still capped at 13,107,200 bytes (12.5 MiB) by the proxy, so
uploads larger than 6 MiB are chunked by the browser:

| Layer | Limit | Over the limit |
| --- | --- | --- |
| Upload dialogs in the browser | `MAX_UPLOAD_SIZE` MiB per file (50 MiB) | Nothing is sent. The dialog says "*name* exceeds maximum allowed size of 50 MB". |
| Institute proxy | 13,107,200 bytes per request (12.5 MiB) | Apache's 413 page (only hit if a single request bypasses app chunking). |
| App's nginx | `MAX_UPLOAD_SIZE` MiB per request (50 MiB) | nginx's 413 page. |
| App | `MAX_UPLOAD_SIZE` MiB per file (50 MiB) | "File too large" (413 JSON `too_large` on chunk finalize, or 422 from multer). For a project ZIP the dialog says "This file is too large to upload. The maximum size is 50 MB." |

`MAX_UPLOAD_SIZE` is `50` (the app default). `test_uploadlimit.py` verifies
that a base64-encoded 6 MiB chunk (`UPLOAD_CHUNK_RAW_BYTES`, ~8 MiB encoded plus
form overhead) stays well below both the 12.5 MiB proxy limit and the app's
nginx limit, and that `MAX_UPLOAD_SIZE` stays at least 50 MiB. The same setting
caps files copied with a project and files linked from another project's output,
and caps a ZIP's unpacked size at six times the limit (300 MiB).

The proxy also refuses, with 403, any upload whose bytes contain `${...}`,
`$(...)`, or a line starting with `--` at least as long as the browser's form
boundary (ModSecurity rule 200004, "possible unmatched boundary"), as well as
multipart `name` / `relativePath` fields whose value starts with a shell
command word followed by a space (e.g. `zip x`, `ls x`, `bash x`), contains
`${...}`, `$(...)`, or `; <cmd>`. Compressed images, PDFs, fonts and ZIPs
contain `--` boundary-like lines by chance, whatever their size: 407 of the
4,421 fonts, images and documents (20 KB to 12 MiB) in the app image do,
mostly fonts.

To avoid those 403s and the 12.5 MiB single-request cap in the app:

- **Metadata encoding:** every browser upload client encodes `name`,
  `relativePath` (when present), and the `qqfile` filename as UTF-8 in
  unpadded base64url (only `A-Z a-z 0-9 - _`) with
  `X-Overleaf-Upload-Metadata-Encoding: base64`, and the web app decodes them
  (`decodeEncodedUploadMetadata`) before controller validation. The
  filename must contain no `=`: the proxy's ModSecurity rule 920120
  refuses any multipart filename containing `=`, `;`, `'` or `"`, so padded
  base64 got an Apache `403` for every name that was not a multiple of
  3 bytes long (for example every `.zip` project upload named
  `project.zip`; fixed 20 December 2026). It must contain no `/` either,
  because busboy keeps only what follows the last `/` of a filename. The
  app still accepts padded standard base64 from pages loaded before the
  fix.
- **Uploads up to 6 MiB (`UPLOAD_CHUNK_RAW_BYTES`):** every client inspects the
  file's bytes before sending; only when the bytes contain `${`, `$(`, or a line
  starting with `--` at least 24 bytes long (below every browser's boundary
  length), the client base64-encodes the `qqfile` part (~8 MiB max) and sets
  `X-Overleaf-Upload-Encoding: base64`, which the web app decodes right after
  multer (`decodeEncodedUpload`). Normal files that do not match those patterns
  are sent unencoded in one request.
- **Uploads over 6 MiB (up to 50 MiB):** the browser splits the file into
  6 MiB raw chunks, base64-encodes each chunk (~8 MiB, under the 12.5 MiB proxy
  cap), and posts each to `POST /upload-chunk` (`X-Overleaf-Upload-Id`,
  `X-Overleaf-Upload-Chunk-Index`, `X-Overleaf-Upload-Chunk-Total`,
  `X-Overleaf-Upload-Encoding: base64`). Once all chunks are staged, the
  browser sends the normal upload request with a 1-byte placeholder `qqfile`,
  encoded metadata, and `X-Overleaf-Upload-Finalize` /
  `X-Overleaf-Upload-Chunk-Total`; the server (`finalizeChunkedUpload`) verifies
  ownership and total size against `MAX_UPLOAD_SIZE` and streams the chunks into
  a single file before passing it to the controller.
  A file that announces more parts than `MAX_UPLOAD_SIZE` allows is refused at
  its first part (413). The unfinished uploads of one person may announce at
  most 400 parts together (about 2.3 GiB); the next upload is refused (429)
  until one finishes or is cleaned up, an hour after its last part.

For anything that still hits a proxy 403 or 413, Apache's 403 is an HTML page
while the app's own 403 (an expired session) is plain text, so the upload
dialogs tell the two apart: after Apache's they say that the network's security
filter refused the upload and that the user is still logged in, and the file is
not added. Before that change the editor's dialog showed "Session Expired.
Redirecting to login page" and reloaded the project. Request bodies that are
not file uploads are refused (413) from 131,072 bytes. Only the proxy's
administrators (DCS) can change these.

### Requested proxy change

The app handles the 403 upload patterns, filename rules, and uploads up to
50 MiB through `/upload-chunk` on its own. The DCS change below remains
optional cleanup if single unchunked uploads above 12.5 MiB or dropping
ModSecurity rule 200004 at the proxy are still desired:

In the `latex.iitmandi.ac.in` VirtualHost:

```apache
<IfModule security2_module>
    # 52 MiB: a 50 MiB file and its form fields (optional if unchunked uploads > 12.5 MiB are wanted)
    SecRequestBodyLimit 54525952
    # binary uploads match the multipart "unmatched boundary" check
    SecRuleRemoveById 200004
</IfModule>
```

Before that proxy change, unchunked probes larger than 12.5 MiB or containing
long `--` lines print `413 Apache` and `403 Apache`:

```
head -c 20967424 /dev/zero > /tmp/upload-check.bin
printf 'one\n--%080d\nthree\n' 0 > /tmp/upload-check.txt
for f in /tmp/upload-check.bin /tmp/upload-check.txt; do
  curl -sS -o /dev/null -w '%{http_code} %header{server}\n' \
    -F "qqfile=@$f" https://latex.iitmandi.ac.in/img/upload-limit-check
done
```

After the proxy change, neither probe is refused by Apache.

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

## Request bodies

The proxy refuses, with Apache's 403 page, any request body that contains
`${...}` or `$(...)`, whatever the Content-Type (measured on 18 December
2026; `a{1:b}c` and `a$b` pass, `a${1:b}c` and `a$(id)b` do not, and a JSON
`\u0024` escape is decoded first). The browser's JSON helpers
(`fetch-json.ts`, which async forms also use via `hydrate-form.ts`) inspect
the serialized JSON text and, when it contains `${...}`, `$(...)`, `;`
followed by whitespace, `)` followed by optional whitespace and `(`, or a
listed shell command word followed by whitespace at the start of a string value
or after `"`, `:`, `=`, `;`, or a newline,
send header `X-Overleaf-Body-Encoding: base64` with the UTF-8 JSON wrapped
in `{"payload": ...}` so no risky bytes reach the proxy; non-risky bodies
stay unchanged. `EncodedJsonBody.mjs` in the web app decodes those requests
before method override, CSRF and schema validation. My snippets keeps its
existing `payload` form (whose base64 body contains no risky characters, so
it passes through for `MySnippetsController.mjs` to decode). Under the
proxy's 128 KiB non-file request cap, base64 encoding leaves an effective
JSON body limit of about 96 KiB. Any new route whose browser calls use the
shared JSON helpers is covered automatically without route-specific
encoding, unless a client bypasses those helpers.

The proxy also answers 400 to a JSON body that holds more than about 1000
separate values, whatever its size (measured on 28 December 2026: 800 numbers
pass, 1200 do not), and 413 to a non-file body above 128 KiB. A long list of
numbers or a picture therefore has to go as a file part of a form, which
passes up to 12.5 MiB. The handwriting panel does this
(`services/web/modules/handwriting-input/frontend/js/send-ink.ts`).

## Google Drive uploads

**Upload Zipped Project** and the editor's **Upload** dialog can offer
**Upload from Google Drive**. It runs only in the browser: Google Identity
Services asks the user, in a Google pop-up, to let this site open the files
they pick (scope `https://www.googleapis.com/auth/drive.file`, which gives no
access to any other file), the Google Picker shows their Drive, and the browser
downloads the chosen file from the Drive API and hands it to the same upload
code as a file from the computer. So the 50 MiB limit, the base64 encoding and
6 MiB chunking under [Upload limits](#upload-limits), and the refusal messages
all apply unchanged, and the proxy never sees a request to Google. The server
never talks to Google and stores no Google token; the token stays in the
page's memory until it expires (about an hour). Google Docs, Sheets and Slides
files cannot be downloaded as they are, so the dialog refuses them and asks
the user to download a copy (File › Download) and upload that.

The button stays hidden until all three values below are set. They are
public (every browser receives them), but keep them out of this public
repository: put them in `compose/secrets.env` on the server, which deployments
do not replace, then restart the app container.

```
GOOGLE_PICKER_API_KEY=<API key>
GOOGLE_OAUTH_CLIENT_ID=<client ID>.apps.googleusercontent.com
GOOGLE_CLOUD_PROJECT_NUMBER=<project number>
```

Google Cloud setup, done once by an administrator of the iitmandi.ac.in
Google Workspace (nothing here has been created yet):

1. In the Google Cloud console, create a project inside the iitmandi.ac.in
   organisation, for example `iitmandi-latex`. Its **project number** (on the
   project's dashboard, not the project ID) is `GOOGLE_CLOUD_PROJECT_NUMBER`.
2. **APIs & Services › Library:** enable the **Google Picker API** and the
   **Google Drive API**.
3. **Google Auth Platform › Branding / Audience** (the OAuth consent screen):
   user type **Internal**, so only iitmandi.ac.in accounts can sign in and
   Google needs no app verification. App name `IIT Mandi LaTeX`, support and
   developer contact the AcadSecy address, authorised domain
   `iitmandi.ac.in`. Under **Data access** add the scope
   `https://www.googleapis.com/auth/drive.file` only.
4. **Clients › Create client:** type **Web application**, authorised
   JavaScript origin `https://latex.iitmandi.ac.in` (no path, no trailing
   slash); no redirect URI is needed. Its client ID is
   `GOOGLE_OAUTH_CLIENT_ID`; the client secret is not used.
5. **APIs & Services › Credentials › Create credentials › API key:** restrict
   it to **Websites** with referrer `https://latex.iitmandi.ac.in/*`, and to
   the **Google Picker API** only. This is `GOOGLE_PICKER_API_KEY`.

To test on staging or a local stack, add that site's origin to the client's
authorised JavaScript origins and the key's referrers.

The app's Content-Security-Policy needs no change. On pages it limits only
scripts, with `'strict-dynamic'`, which lets the page's own nonced scripts load
`https://apis.google.com/js/api.js` and `https://accounts.google.com/gsi/client`
(and lets those load the Picker); it sets no `frame-src` or `connect-src`, so
the Picker's frame from `docs.google.com` and the download from
`www.googleapis.com` are allowed. If the policy ever gains `default-src`,
`frame-src` or `connect-src`, allow exactly those hosts. The app's
`Cross-Origin-Opener-Policy: same-origin-allow-popups` lets the sign-in
pop-up report back. Users whose browser blocks pop-ups for the site are told
to allow them.

## Word import

**New project › Word document** (on a first visit, **Create a new project ›
Import Word document**) turns a `.docx` file into a LaTeX project
(#92). The person first sees what was kept, changed and left out; only
**Create project** makes a project. `ENABLE_WORD_IMPORT=true` in `server.env`
turns it on (it also requires `SANDBOXED_COMPILES=true`, which
`docker-compose.yml` sets).

- **Turn it off:** set `ENABLE_WORD_IMPORT=false` and restart the app container.
  The menu entry is gone and `/word-import` answers 404. Projects that were
  already made are ordinary LaTeX projects and stay as they are.
- **Isolation:** a file is only ever opened in a container of its own, started
  from the compile image like a compile: no network, read-only system, 768 MB
  of memory, one processor, 64 processes, 90 seconds. The compile image needs
  `python3`, which it has; nothing else is installed.
- **Load:** two files are converted at a time and the next ones wait up to 45
  seconds, after which the person is asked to try again. Most files take less
  than two seconds. `WORD_IMPORT_MAX_CONCURRENT` and
  `WORD_IMPORT_TIMEOUT_SECONDS` change this. One person can convert 40 files
  an hour.
- **What is kept:** neither the Word file nor a refused conversion. A converted
  project waits in `/var/lib/overleaf/tmp/dumpFolder/word-import` for at most an
  hour, and for less when the person creates or cancels it.
- **Check:** where Word import is on, `deploy/pi/smoke-test.py` imports a small
  Word file, compiles the project and tries a file that is no Word file. Where it
  is off, it checks that `/word-import` answers 404.

What it converts and what it does not is in
[`services/clsi/word-import/README.md`](../../services/clsi/word-import/README.md),
how it was tested in
[`doc/testing/word-import-92.md`](../../doc/testing/word-import-92.md).

## PDF to Word

**New project › PDF to Word** makes a Word file of a PDF, a scan or a photo of
a printed page. `PDF_TO_WORD_ENABLED=true` in `server.env` turns it on and
`false` off, each with a restart of the app container. It installs nothing: the
file is read as for PDF to LaTeX, and written as for the Word download of a
project. What comes out well and what does not is in
[`doc/testing/pdf-to-word.md`](../../doc/testing/pdf-to-word.md).

## Compile log

The proxy answers 403 to every URL that ends in `.log`, as the Core Rule Set
does for its restricted extensions (`.log`, `.bak`, `.sql`, `.ini`, `.conf`
and others). Measured on 11 December 2026
(`doc/testing/release-hostname-checks.md`), this previously left the editor's
logs pane empty and prevented the project health panel from reading the log.
The PDF and the other output files are not affected.

The app works around this proxy block by serving the compile log at a
non-`.log` URL while keeping the logical output filename `output.log`:

- Compile responses rewrite the `output.log` URL from `…/output/output.log` to
  `…/compile-log` (`/project/:Project_id/build/:build_id/compile-log` and
  `/project/:Project_id/user/:user_id/build/:build_id/compile-log`).
- Cached build downloads use the
  `/download/project/:Project_id/build/:editorBuildId/output/cached/compile-log`
  alias, which resolves back to `output.log` internally.

The raw `…/output/output.log` path still returns `403 Apache` at the proxy.
If DCS later wants to allow `.log` for compile output directly, load a rule
before the Core Rule Set:

```apache
SecRule REQUEST_FILENAME "@rx ^/(download/)?project/[0-9a-f]{24}/(user/[0-9a-f]{24}/)?build/[0-9a-f-]+/output/output\.log$" \
    "id:1000920,phase:1,pass,nolog,ctl:ruleRemoveById=920440"
```

The id is an example: use a free one from the Institute's range. To check
from any machine (logged out, nothing is stored):

```
p=https://latex.iitmandi.ac.in/project/000000000000000000000000/build/0-0/output
for f in output.log output.aux; do
  curl -sS -o /dev/null -w "$f %{http_code} %header{server}\n" "$p/$f"
done
```

Today `output.log` prints `403 Apache` and `output.aux` an answer from the
app's nginx. After the change both come from nginx.

## Real-time transport

The editor uses WebSocket. On a network that blocks it, the editor changes to
`xhr-polling` after two failures in a row, or once WebSocket has not answered
for 10 seconds, and tries WebSocket again on a later connection.

The Institute proxy answers 403 (`Apache`) to the `text/plain` bodies that
socket.io posts to `/socket.io/1/xhr-polling/...`. The editor therefore sends
them as base64 in JSON, or as a file when they are larger than 120 KiB, and
`services/real-time` takes them out again and answers with
`application/octet-stream`. `operations/smoke-check.py`'s test-account editor
row connects over WebSocket.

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
commit, the tag of `previous_image` in `last-success.json`. That is null when
there was nothing to fall back to: on a first install, a redeploy of the same
image, or when the earlier image was no longer on the host. Then take the tag
from `LATEX_IMAGE` in the `.env` of an earlier
`/srv/iitmandi-latex/deploy/before-*/compose` copy.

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
finish. The nightly backup (03:15 IST) holds the same lock, so a `--commit`
started during it waits until the backup has finished. `monitor.py` shows the
hold in `operations/health.json` and raises an alert once it has lasted 24
hours, so a forgotten hold does not keep `staging` from deploying unnoticed.

`--commit` needs ghcr.io, GitHub and 15 GiB free; without them it stops
before it changes `compose/`. Then roll back by hand while the hold is in
place, if the previous app and compile images are still on the host: copy
`docker-compose.yml`, `server.env`, `mongodb-init-replica-set.js` and (if
present in the backup) `git-access.yml` back
from the `config_backup` in `last-success.json`. If the backup has no
`git-access.yml`, remove it and take it out of `COMPOSE_FILE` in
`compose/.env`; if the backup has it and `COMPOSE_FILE` omits it, add it back
(as `deploy.py --git on` does). Set `LATEX_IMAGE` in
`compose/.env` to `previous_image`, tag the image in the previous image's
`org.iitmandi.compile-image` label as the `TEX_LIVE_DOCKER_IMAGE` of
`server.env`, and run `docker compose up -d` in `compose/`. Copy back only
those files: copying the whole backup also reverts anything edited in
`compose/` since that deployment, such as `docker-compose.override.yml`.

After `staging` is fixed, run `deploy.py --resume`, or delete the hold file
if the installed `deploy.py` predates `--resume`. The next timer run, within
two minutes, installs the `staging` head. If the timer was also disabled,
run `systemctl enable --now iitmandi-latex-deploy.timer`; its first run is
two to three minutes later. The hold condition is in the service file and
that first run in the timer file, so after updating either repeat step 9 of
the installation.

Local migration backups are not off-host disaster recovery: configure the
institute's backup destination before treating this service as production.
