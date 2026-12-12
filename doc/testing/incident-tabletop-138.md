# Launch incident tabletop (#138)

The three release owners walk through two incidents before launch: **loss of
sign-in** and **compile saturation**. For each one they record who calls a
pause, who can revert, what users see and where updates are posted. This page
is the pack for that session. Part 1 is the facts, checked against the code
and measured where possible. Part 2 is the run sheet and the tables to fill in
on the day.

**Status, 10 December 2026:** the pack is ready. The tabletop has not been run
yet; it needs Aditya, Aryan and Ayush together for about an hour.

**Update, 12 December 2026:** the tabletop has still not been run. Since the
pack was written:

- **G1 is fixed** by #233.
- **G2 is fixed** by #232.
- **Part of G5 is fixed** by #232: the monitor now counts a paused container
  as down. This takes effect only once `monitor.py` is installed on the host
  by hand.

Both pull requests are in `staging` at `f9143f0`, which the release hostname
runs (#100). A1 and A2 below have notes on what users see now. One more point
needs checking before the session: the compile limits in force on the host
(see [Scenario B](#scenario-b-compile-saturation)). This update was written
from the repository and GitHub only.

**Build checked:** `claude/oyii-recent-updates-zxmhqy` at `c20fb31`, the
candidate in #229. Its CI and Server image checks pass. The login, queue and
message code it reads is unchanged from staging.

**Environment:** cloud checks only:

- the directory outage used the server's own directory image,
  `glauth/glauth:v2.5.4`, set up by `deploy/pi/ldap-users.sh`, and the app's
  login library;
- the shared login limit was measured on upstream Community Edition, which has
  the same limiter and proxy settings.

Nothing was run against the Institute server.

## Part 1: facts the tabletop relies on

### People and access

| Owner | Release area (#94) | Can do on the server today |
| --- | --- | --- |
| Aditya | Hosting, accounts, rollback, recovery, capacity | SSH (port 2200, `latexiitm_user`) from campus: hold, revert, restart, read logs. Site admin. |
| Aryan | Compile/PDF stability, onboarding, support | To confirm in the tabletop |
| Ayush | Collaboration, browser checks, release email | To confirm in the tabletop |
| DCS | Institute proxy, TLS, host network, campus LDAP (#140) | Everything in front of the app |

Only one person is known to hold the SSH password. If Aditya cannot be
reached, nobody can pause deployments or revert. This is gap G6.

### How a problem is noticed

- **Alerts.** `monitor.py` runs every five minutes. It raises a problem
  after two failed checks, about ten minutes. No alert destination is
  configured yet (#23), so alerts reach only the server's journal. In
  practice the first notice is a user report.
- **What the monitor checks.** It reads only `/status`, container states,
  disk, memory and backups. It does not see:
  - a hung directory (a paused container still reads as running);
  - the editor's real-time path (`smoke-check.py` covers that);
  - the login limit;
  - the compile queue.
- **Compile load** is visible only on **Admin Panel → Capacity and usage**
  (`/admin/capacity`), and only to a site admin who opens the page.

### Pause and revert

All of these need SSH as the deploy user.

| Action | Command | Effect and time |
| --- | --- | --- |
| Pause deployments | `python3 /srv/iitmandi-latex/deploy.py --hold "REASON"` | The timer stops following `staging`. Nothing running changes. |
| Revert to a known image | `python3 /srv/iitmandi-latex/deploy.py --commit <previous 40-character sha>` | Runs during a hold. It interrupts everyone: about 40 s on a quiet server, over 3 minutes when busy. Text is kept; a compile in progress is lost (#119). |
| Restart only the directory | `docker compose restart ldap` in `/srv/iitmandi-latex/compose` | Sign-in returns in seconds. Logged-in users are not affected. |
| Resume deployments | `python3 /srv/iitmandi-latex/deploy.py --resume` | The next timer run, within a minute, deploys the head of `staging`. |

The previous commit is in `/srv/iitmandi-latex/deploy/last-success.json` and
the `before-*` copies. A revert does not undo database migrations.

### Where updates can be posted

- **Site banner.** Admin Panel → System messages.
  - Logged-in users only: `/system/messages` returns nothing to anyone signed
    out. The banner therefore cannot reach the people a sign-in incident locks
    out.
  - A web process refreshes its copy every 20 to 30 s.
  - A page that is already open asks again only every 15 minutes, so most
    people see it on their next page load.
- **Login page text.** `OVERLEAF_LOGIN_SUPPORT_TEXT` is shown to people
  signed out. Changing it means editing `server.env` and restarting the app,
  which interrupts everyone. It is not usable during an incident.
- **Outside channels** (to decide in the tabletop): the release email list,
  course or batch groups, the #94 thread for the team.

## Scenario A: loss of sign-in

The server signs people in through its own directory container
(`iitmandi-latex-ldap`, glauth). Every login asks the directory first,
email addresses included (`LDAPRouter.mjs`). When the directory refuses or
fails an email address, the app then tries the local account. Campus LDAP
stays off (#97).

### A1. The directory container stops

Measured with the same image, the server's options and the app's login
library (`passport-ldapauth`, `handleErrorsAsFailures: true`):

| Directory | Outcome | Time |
| --- | --- | --- |
| Running, right password | signed in | 0.02 s |
| Running, wrong password or unknown user | 401 | 0.01 s |
| Container stopped | 500, `connect EHOSTUNREACH` | 4.1 s |

**What users see:** the app answers a directory error with the same key as a
wrong password (`LDAPAuthenticationController.mjs`). The login page says:

> Your email or password is incorrect. Please try again, or set or reset your
> password.

The support text under the form sends them to the DCS password reset. People
will retry and reset passwords that were never wrong; each retry also counts
toward the login limits (A3).

Other effects:

- Local accounts (email logins) still work, about 4 s slower.
- People already signed in are not affected: sessions live in Redis.

**Detection:** the monitor reports `iitmandi-latex-ldap is not healthy
(exited)` after about ten minutes, but only to the journal (G4).

**Recovery:** `docker compose up -d ldap` (Aditya). The container restarts by
itself unless it was stopped by hand.

**Since #233 (in `f9143f0`):** an LDAP sign-in during a directory outage
gets 503 and its own message, after about 5 s:

> Sign-in is unavailable because the login directory is not answering. Your
> password has not changed. Please try again in a few minutes.

A wrong password still gets the old message. The #233 pull request has the
measurements.

### A2. The directory hangs

Measured with the container paused:

| Settings | Outcome |
| --- | --- |
| As on the server: no `OVERLEAF_LDAP_TIMEOUT` or `OVERLEAF_LDAP_CONNECT_TIMEOUT` | no answer after 120 s |
| As on the server, logging in with an email address | no answer after 30 s (stopped there) |
| `OVERLEAF_LDAP_TIMEOUT=10000`, `OVERLEAF_LDAP_CONNECT_TIMEOUT=5000` | 500 after 10.0 s |

**What users see:** the login button spins, for local accounts too, because
their login also asks the directory first. The app's nginx waits up to 10
minutes, so what ends the request is the Institute proxy's timeout, which has
not been measured. With Apache's usual 60 s, the form would then show
"Something went wrong. Please try again."

**Detection:** none. A paused or stuck container still reads as running, and
`/status` does not touch the directory (G5).

**Recovery:** `docker compose restart ldap`.

**Since #232 and #233 (in `f9143f0`):** `server.env` sets
`OVERLEAF_LDAP_CONNECT_TIMEOUT=5000` and `OVERLEAF_LDAP_TIMEOUT=10000`.

- An LDAP sign-in against a hung directory gets the A1 message after 10 s.
- An email sign-in reaches the local account after 10 s.

The monitor in #232 reports a paused directory as `not healthy (paused)`
after two checks, but only once it is installed on the host. A directory
that is stuck without being paused still reads as running.

### A3. Many people sign in at once

All public traffic reaches the app through the Institute proxy. The app trusts
only its own nginx (`trustedProxyIps: 'loopback'`), and that nginx does not
take the client address from `X-Forwarded-For`. So every login counts against
one address, the proxy's, and the login limit of 20 per minute per address is
shared by the whole campus.

Measured on upstream Community Edition: 25 different people, each with their
own address in `X-Forwarded-For`, tried to sign in. Attempts 1–20 got 401 and
21–25 got 429. The web log recorded the limit against the proxy's address
(`"path":"overleaf-login","key":"172.18.0.1"`).

**What users see**, from their first attempt once the minute's 20 are used:

> Too many attempts. Please wait for a while and try again.

The limiter counts every attempt, successful ones included. A class of 60
signing in at the start of a lab would leave about 40 people waiting a minute
or more, and their retries add to the count.

**To confirm on the server** (read-only; not done from here):

```
docker exec iitmandi-latex printenv OVERLEAF_TRUSTED_PROXY_IPS
docker exec iitmandi-latex grep -c '"overleaf-login"' /var/log/overleaf/web.log
docker exec iitmandi-latex-mongo mongosh sharelatex --quiet \
  --eval 'db.users.distinct("lastLoginIp")'
```

If the first prints nothing and the last prints a single address for
everyone, all logins share one limit.

**Fix:** set `OVERLEAF_TRUSTED_PROXY_IPS=loopback,<proxy address>` once DCS
confirms the proxy's address (G3).

### A4. The Institute proxy or certificate fails

Users get the proxy's error page or a browser certificate warning. The app
and the campus address `http://172.19.17.79:8080` keep working. Only DCS can
fix this (#140); the team's part is to notice, tell users and escalate.

### Questions for scenario A

1. Who is told first, and how? A user report comes in through Report a
   problem, a message to a team member, or a class group.
2. Who decides it is an incident, and how long after the first report?
3. Which channel tells users who cannot sign in? The banner cannot.
4. When does it go to DCS, and through whom? What do we send them?
5. If Aditya is not reachable, what can the others do?

## Scenario B: compile saturation

Settings on the server (`deploy/server/server.env`):

| Setting | Value |
| --- | --- |
| Compile slots | 4 (`COMPILE_QUEUE_SLOTS`) |
| Longest wait for a slot | 300 s |
| Turn length | 60 s |
| Paused compiles | at most 2 |
| One compile | 120 s, 1 CPU, 1.5 GiB |
| Editor places | 15 normal, 25 elastic (others wait in the waiting room) |

`capacity.override.yml` (100/200 places, 8 slots) is not part of these
settings unless someone has installed it on the host.

**To check before the session (12 December):** other records say the host has
its own `compose/docker-compose.override.yml`:

- The rollback rehearsal found that it changed on 2 December.
- The #118 disk record ran "the live capacity override: 8 compile slots".

If that file is `capacity.override.yml`, the server has 8 slots and 100/200
editor places, not the values in the table. A site admin can read the
effective values on `/admin/capacity`. On the host, run:
`docker exec iitmandi-latex printenv COMPILE_QUEUE_SLOTS EDITOR_SESSION_LIMIT EDITOR_SESSION_MAX`.

**What users see**, from the editor code:

- While waiting, the Recompile button reads **Queued (#N)**.
- After 300 s without a slot, the logs show **Server Error**: "Sorry, the
  compile server for your project was temporarily unavailable. Please try
  again in a few moments."
- Automatic compiles back off with: "Due to high server load, background
  recompilation has been temporarily disabled. Please recompile by clicking
  the button above."
- People already compiling take 60 s turns, so long documents finish later.

**Detection:** a site admin opening `/admin/capacity` sees the active,
waiting and paused counts and recent outcomes. Rejections are counted in the
`compile-queue-rejected` metric. Nothing alerts (G5).

**Levers:**

- **Banner:** ask people to turn off automatic compiles and compile less
  often. They are signed in, so the banner reaches them.
- **More slots:** install `capacity.override.yml` or change
  `COMPILE_QUEUE_SLOTS` and restart the app. This needs SSH and interrupts
  everyone for 40 s to over 3 minutes. Do it only if the host has CPU to
  spare; `/admin/capacity` and `docker stats` show that.
- **Fewer editors:** lower `EDITOR_SESSION_LIMIT`, which also needs a
  restart. New arrivals wait in the waiting room instead of the compile
  queue.
- **No action:** the queue clears on its own when the burst ends. Decide in
  advance how long to wait before pulling either lever above.

### Questions for scenario B

1. At what queue length or wait does someone act, and who watches
   `/admin/capacity` during a lab or a deadline?
2. Who may restart the app in the middle of the day, and who agrees first?
3. What do we tell people whose compile failed after 300 s?
4. If a deadline is the cause, do we ask the instructor to extend it?

## Part 2: run sheet

Allow about 60 minutes. One person reads the injects aloud and keeps time. A
second person writes down each decision with the time it was made.

| Time | Inject |
| --- | --- |
| 0:00 | 11:05 IST on a lab day. A student messages: "it says my password is wrong, but it isn't". |
| 0:05 | Three more reports. One student has reset their LDAP password on the DCS page and still cannot sign in. |
| 0:10 | The journal shows `iitmandi-latex-ldap is not healthy (exited)`. (A1) |
| 0:20 | Variation: the container shows Up, but logins spin. (A2) |
| 0:25 | Variation: the directory is fine, but a class of 60 starts signing in at 14:00 and most see "Too many attempts". (A3) |
| 0:35 | 23:30 IST, the night before a submission. Students report "Queued (#9)", then Server Error. (B) |
| 0:45 | The queue is still long 20 minutes later. A student asks for an extension. |
| 0:50 | Wrap up: fill in the tables below and agree the gaps' owners. |

### Responsibility table (fill in during the tabletop)

| Decision or action | Primary | Backup | How | Within |
| --- | --- | --- | --- | --- |
| Acknowledge a user report | | | | |
| Declare an incident | | | | |
| Pause deployments (`--hold`) | Aditya | | SSH | |
| Revert to the previous image | Aditya | | SSH, `--commit` | |
| Restart the directory or app | Aditya | | SSH | |
| Post the site banner | | | Admin Panel → System messages | |
| Tell people who cannot sign in | | | | |
| Escalate to DCS | | | | |
| Post the resolution and record it on GitHub | | | | |

### Outcomes (fill in during the tabletop)

| Inject | Decision | Who | Time from first report | User message and channel |
| --- | --- | --- | --- | --- |
| A1 | | | | |
| A2 | | | | |
| A3 | | | | |
| B | | | | |

### Escalation times to agree

Proposed starting points, to accept or change on the day:

| Step | Within |
| --- | --- |
| Acknowledge a report | 15 minutes, 09:00–23:00 IST |
| First user update | 30 minutes |
| Escalate to DCS for anything in front of the app | 30 minutes |
| Decide on revert, pause or wait | 60 minutes |
| Record on GitHub | the same day |

### Messages ready to send

- **Sign-in problem:** "IIT Mandi LaTeX sign-in is not working right now. Your
  password is not wrong: please do not reset it. Your projects are safe. We
  will post here when it is back."
- **Compiles busy:** "Compiles are queued because many people are compiling at
  once. Please turn off auto-compile (the arrow next to Recompile) and compile
  only when needed. Your text is saved."
- **Resolved:** "IIT Mandi LaTeX sign-in and compiles are working again. If
  something still fails, use Report a problem on the site."

## Gaps found while preparing

| # | Gap | Proposed fix | Owner | Status, 12 December |
| --- | --- | --- | --- | --- |
| G1 | A directory outage is shown as a wrong password (A1). | Answer a directory error with its own message, such as "Sign-in is unavailable; your password has not changed". | Code change, Aditya | **Fixed** by #233, in `f9143f0` |
| G2 | A hung directory leaves every login hanging, local accounts too, with no limit (A2). | Set `OVERLEAF_LDAP_TIMEOUT=10000` and `OVERLEAF_LDAP_CONNECT_TIMEOUT=5000` in `server.env`. | Aditya | **Fixed** by #232, in `f9143f0` |
| G3 | The 20-per-minute login limit is shared by everyone behind the proxy (A3). | Confirm on the host, get the proxy's address from DCS, then set `OVERLEAF_TRUSTED_PROXY_IPS`. | Aditya with DCS | Open: not yet checked on the host |
| G4 | Alerts reach only the journal. | Choose a destination and responder (#23). | Aditya | Open |
| G5 | The monitor misses a hung directory, the editor path and the compile queue. | Add a directory bind check and a queue-length reading to `monitor.py`, or run `smoke-check.py` on a schedule. | Aditya | Partly fixed: #232 reports a paused container once `monitor.py` is installed on the host. A stuck directory, the editor path and the queue are still not seen. |
| G6 | Only one person can hold, revert or restart. | Give a second owner SSH access, or a documented handover. | Aditya | Open (#98 has the same gap for recovery path A) |
| G7 | The site banner cannot reach people who are signed out. | Choose the outside channel in the tabletop. | All three | Open, for the tabletop |

## How the measurements were made

Run from a scratch directory in this order:

1. Set up the directory:
   - `bash deploy/pi/ldap-users.sh b00001` wrote `ldap.cfg` and `ldap.env`.
   - The directory ran as `glauth/glauth:v2.5.4` on a private Docker network
     at a fixed address, as on the server.
2. Time each login. A short Node script created `passport-ldapauth`'s
   `Strategy` with the options the app's `LDAPModuleManager.mjs` passes:
   - the bind DN and the search filter from `ldap.env`;
   - `handleErrorsAsFailures: true`;
   - the timeouts left unset unless the run set them.

   For each run it called `authenticate`, then timed `success`, `fail` or
   `error`.
3. For the outage runs, stop the directory with `docker stop` (A1) or
   `docker pause` (A2).
4. For A3, run 25 sign-ins against upstream Community Edition on
   `127.0.0.1:8081`:
   - each one fetched `/login` for a session and CSRF token, then posted a
     wrong password for a different email;
   - each one sent a different `X-Forwarded-For` address
     (`10.50.0.1`–`10.50.0.25`).
