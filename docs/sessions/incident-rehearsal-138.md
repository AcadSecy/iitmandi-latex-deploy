# One-hour incident rehearsal for three owners (#138)

A 60-minute talk-through rehearsal for the three release owners (Owner 1, Owner 2, Owner 3). It uses three made-up incidents to practise who decides, who runs commands, who talks to DCS, and how users are told. Do not touch the live server during this session.

Background facts and older measurements are in [`doc/testing/incident-tabletop-138.md`](../../doc/testing/incident-tabletop-138.md). Current deploy, monitor, and rollback commands are in [`deploy/server/README.md`](../../deploy/server/README.md) and [`deploy/server/operations/README.md`](../../deploy/server/operations/README.md).

## Aim

Make sure all three owners can handle a sign-in outage, a jammed compile queue, and a bad update without guessing, without relying on one unreachable person, and without leaving users silent.

## What to prepare

- One hour on the calendar with all three owners together (one reads the injects and keeps time as Facilitator, one writes decisions as Note-taker, and all three answer as owners).
- This sheet and a blank copy of the tables under **What to write down**.
- Check these live facts before the hour (read-only, no restarts):
  - Current sign-in mode: Google sign-in is live; campus LDAP is off.
  - Deploy rule in force: automatic updates install from `staging` only while fewer than 3 people have a project open (`--fewer-than 3`).
  - Current capacity settings on **Admin Panel → Capacity and usage** (`/admin/capacity`): `capacity.override.yml` sets 600 editor places, 32 compile slots, and up to 1,000 compile containers, 600 of them made in advance (`server.env` defaults are 15 / 25 and 4).
  - Current alert state: check whether an alert destination is configured (`#23`); without one, `monitor.py` writes only to the system journal and `alert-events.jsonl`.
  - Current DCS contact and outside channel for signed-out users (if already agreed).
- Keep these commands visible for discussion only (do not run them):
  - Pause updates: `python3 /srv/iitmandi-latex/deploy.py --hold "REASON"`
  - Revert to a previous image: `python3 /srv/iitmandi-latex/deploy.py --commit <previous 40-character sha>`
  - Check migration changes before reverting: `git diff --name-only <previous_sha> <current_sha> -- tools/migrations deploy/server/docker-compose.yml`
  - Resume updates: `python3 /srv/iitmandi-latex/deploy.py --resume`
  - Restart directory (only if directory login is used): `docker compose restart ldap` in `/srv/iitmandi-latex/compose`
  - Origin status: `http://127.0.0.1:8080/status`
  - Deploy log: `journalctl -u iitmandi-latex-deploy.service`
  - Monitor journal: `journalctl -t iitmandi-latex-monitor`
  - Compile queue metric: `docker exec iitmandi-latex curl -s -A kube-probe http://127.0.0.1:4000/metrics | grep compile_queue`
  - Post-deploy check: `python3 /srv/iitmandi-latex/operations/smoke-check.py --public https://latex.iitmandi.ac.in --origin http://127.0.0.1:8080 --container iitmandi-latex --state /srv/iitmandi-latex/deploy` (checks `origin`, `public`, logged-out `editor`, `support`, and `release`; set `SMOKE_EMAIL` and `SMOKE_PASSWORD` in the environment to also run the test-account `editor` edit/undo and `compile` checks)

Reminder: **Admin Panel → System Messages** (**Post Message**, **Clear all messages**) only reaches signed-in users. It does not reach anyone locked out on the login page.

## Steps with exact words to say

The Facilitator reads each inject aloud at its time mark. Ask the group the questions right after each inject.

### 0:00 to 0:05: Opening

Say: "This is a one-hour talk-through rehearsal for IIT Mandi LaTeX. Nobody should run commands on the live server. We have three made-up incidents. For each one, tell me who acts first, what you check, when you escalate, what you say to users, and where you post it. Our Note-taker will record each decision and the time it takes. Let us start."

### 0:05 to 0:22: Incident 1, loss of sign-in on a lab morning

**0:05, inject 1a.** Say: "It is 11:05 IST on a lab day. Four students message that they cannot sign in. They see `The Google login did not work. Please try again.` One student says they tried resetting their Institute password anyway. `/status` still answers 200."

Ask:
1. "Who acknowledges these reports, and how soon?"
2. "Who checks whether this is a Google issue, a proxy issue, or our server?"
3. "How does an administrator sign in right now?" (Expected fact: `/login?local=1` with a tested admin app password while Google sign-in is on.)

**0:12, inject 1b.** Say: "Six more students report the same message. Someone suggests posting a notice in **Admin Panel → System Messages**. Another owner asks whether the 20-per-minute login limit is blocking the class."

Ask:
1. "Will **System Messages** reach these students? If not, which outside channel do we use?" (Expected fact: no, signed-out users cannot see `/system/messages`.)
2. "Who contacts DCS, and what exact facts do we send without sharing passwords or codes?"
3. "If this happened on a directory-login setup instead, what message would students see?" (Expected fact: `Sign-in is unavailable because the login directory is not answering. Your password has not changed. Please try again in a few minutes.`, after 5 s stopped or 10 s hung. Fix: `docker compose up -d ldap` if stopped, or `docker compose restart ldap` if hung.)
4. "Is the 20-per-minute login limit still shared across campus?" (Expected fact: `OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL=true` separates login buckets by email, though `OVERLEAF_TRUSTED_PROXY_IPS` is still unset so `lastLoginIp` shows one proxy address.)

### 0:22 to 0:39: Incident 2, compile queue jammed before a deadline

**0:22, inject 2a.** Say: "It is 23:30 IST, the night before a major submission. Students report that the **Recompile** button says **Queued (#9)**. Some then see **Server Error**: `Sorry, the compile server for your project was temporarily unavailable. Please try again in a few moments.` Others see **Auto compile** turned off with `Due to high server load, background recompilation has been temporarily disabled. Please recompile by clicking the button above.`"

Ask:
1. "Where do you look first, and what does the **Stale** badge mean if you see it?" (Expected fact: **Admin Panel → Capacity and usage** at `/admin/capacity`; click **Refresh readings** if older than 30 s. Check the `compile_queue` metric if the page stays stale.)
2. "Will `monitor.py` have alerted anyone?" (Expected fact: it raises `compile-queue` when the first waiting compile has waited 60 s or longer across two checks, about 10 minutes, but alerts reach only the journal and `alert-events.jsonl` until a destination is configured for `#23`.)
3. "What message can reach these students right now?" (Expected fact: **Admin Panel → System Messages** reaches signed-in users. Ask them to turn off **Auto compile** and compile only when needed.)

**0:30, inject 2b.** Say: "Twenty minutes later the queue is still full. A student asks whether you will restart the server or ask the instructor for an extension."

Ask:
1. "What are the costs of waiting versus raising `COMPILE_QUEUE_SLOTS` or lowering `EDITOR_SESSION_LIMIT`?" (Expected fact: changing limits requires a restart that interrupts everyone for about 40 s on a quiet server and over 3 minutes when busy; do not add slots unless CPU has room.)
2. "Who approves a late-night restart, and who decides whether to ask the instructor for an extension?"

### 0:39 to 0:54: Incident 3, bad update breaks editing while `/status` stays green

**0:39, inject 3a.** Say: "Five minutes after an automatic update from `staging` ran while only two editors were open, students report that the editor will not reconnect and edits fail to save. **Report a problem** shows a new commit hash. Meanwhile, `http://127.0.0.1:8080/status` answers `200`, and `monitor.py` reports healthy."

Ask:
1. "Why did `monitor.py` stay green, and which command catches an editor-only failure?" (Expected fact: `monitor.py` checks `/status`, container states, disk, memory, backups, and the compile queue, not the WebSocket editor path; `smoke-check.py` checks the WebSocket editor path and compiling.)
2. "What command stops the next automatic update right away?" (Expected fact: `python3 /srv/iitmandi-latex/deploy.py --hold "REASON"`.)

**0:47, inject 3b.** Say: "Owner 1, who usually runs SSH commands, is travelling with no signal. The previous commit is recorded in `/srv/iitmandi-latex/deploy/last-success.json`."

Ask:
1. "Who else can pause, revert, or restart when Owner 1 cannot be reached?"
2. "Before running `deploy.py --commit <previous 40-character sha>`, what must you check first?" (Expected fact: database migrations and `docker-compose.yml` changes, because a revert does not undo migrations. Also check whether **Admin Panel → Open/Close Editor** is needed: **Close Editor**, **Disconnect all users**, **Reopen Editor**.)
3. "How long will the revert interrupt people, and how do you prove the site is working again before lifting the hold with `--resume`?" (Expected fact: about 40 s quiet, over 3 minutes busy; text is kept, compiles in progress are lost. Run `smoke-check.py` for editor and compile checks, then test a real project.)

### 0:54 to 1:00: Wrap up

Say: "Let us finish the tables together. For every blank cell or gap we found, name one owner and a date. Confirm our outside channel for signed-out users and our ready-to-send messages."

### Ready-to-send messages (review and approve)

- **Sign-in problem:** "IIT Mandi LaTeX sign-in is not working right now. Your password is not wrong: please do not reset it. Your projects are safe. We will post an update here when it is back."
- **Compiles busy:** "Compiles are queued because many people are compiling at once. Please turn off Auto compile (the arrow next to Recompile) and compile only when needed. Your text is saved."
- **Planned revert or restart:** "We are restarting IIT Mandi LaTeX to fix a fault. Your saved text is safe, but a compile in progress will stop. Please wait a few minutes and reload the page."
- **Resolved:** "IIT Mandi LaTeX sign-in, editing, and compiles are working again. If something still fails, use Report a problem on the site."

## What to write down

Keep real names, passwords, and private addresses out of the public repository. Use role labels here and keep the private contact sheet separately.

- Date and time (IST):
- Owners present: Owner 1, Owner 2, Owner 3 (mark Facilitator and Note-taker)
- Build commit live on the day:
- Outside channel agreed for signed-out users:

### Responsibility table

| Decision or action | Primary | Backup | How | Target time |
| --- | --- | --- | --- | --- |
| Acknowledge a user report | | | | |
| Declare an incident | | | | |
| Check `/admin/capacity` and `smoke-check.py` | | | | |
| Pause updates (`--hold`) | | | SSH | |
| Revert to previous image (`--commit`) | | | SSH | |
| Restart directory or app | | | SSH | |
| Post site banner | | | Admin Panel → System Messages | |
| Message signed-out users | | | Outside channel | |
| Escalate to DCS | | | | |
| Ask an instructor for a deadline extension | | | | |
| Resume updates (`--resume`) and write note | | | SSH and GitHub issue | |

### Incident outcomes

| Incident | Decision taken | Who decided | Time from first report | User message and channel |
| --- | --- | --- | --- | --- |
| 1. Loss of sign-in | | | | |
| 2. Compile queue jammed | | | | |
| 3. Bad update breaks editing | | | | |

### Target times agreed

| Step | Agreed time (starting proposal) |
| --- | --- |
| Acknowledge a report | 15 minutes, 09:00 to 23:00 IST |
| First user update | 30 minutes |
| Escalate to DCS for proxy, TLS, or Google issues | 30 minutes |
| Decide to wait, restart, or revert | 60 minutes |
| Post short summary on GitHub (no personal data) | same day |

### Gaps found

| Gap | Owner | Target date |
| --- | --- | --- |
| Alert destination (`#23`) | | |
| Backup SSH access (`#98`) | | |
| Outside channel for signed-out users | | |
| DCS contact for Google sign-in (`#140`) | | |
| Other gap found during the hour | | |

## When it counts as passed

The rehearsal passes when all of the following are true:

- All three owners attend the full 60 minutes and walk through all three incidents.
- Every row in the **Responsibility table** has both a Primary and a Backup owner, so no single person blocks pausing, reverting, or restarting.
- The team agrees on one outside channel for users who cannot sign in.
- Every incident row in **Incident outcomes** has a decision, owner, elapsed time, and user message.
- Target times are accepted or changed by all three owners.
- Every gap found (including `#23`, `#98`, and `#140` if still open) has an owner and a target date, with a short summary posted on issue `#138` without personal details or private host data.
