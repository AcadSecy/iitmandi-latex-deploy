# Launch decision record (#94)

## Status on 25 December 2026

**Live:** release 21, build `56823a6420`, since 10:17 IST on 25 December. Releases 4 to 21 went live since 23 December. Each went live after the full tests and the image check. Sign-in is with Google since 23 December. Campus LDAP stays off.

**Updates:** Updates are installed only while fewer than 3 people have a project open (#119, closed).

**Backup:** Every night at 03:15 IST, with about a 5 s pause. The newest 14 are kept on the server. Encrypted copies go to the Institute's Drive by hand; the newest 30 are kept there.

**Load:** 100 people writing and compiling at once without an error ([docs/load-test.md](../../docs/load-test.md)).

**Restore:** onto a second machine from a scheduled backup in about 4 minutes, and that machine came back by itself after a restart ([docs/restore-drill.md](../../docs/restore-drill.md)). Both were virtual machines on a rented computer (#114, #157, closed).

**Support:** The address of the student in charge of support stays for now (owner's decision of 25 December).

**Closed since 19 December, among others:** #16, #17, #18, #27 (phones, checked on a real Android phone), #45 (source ZIP), #97, #98, #115 (encrypted backup copy on the Institute's Drive, read back and compared), #118, #119, #159 (Redis restart, also on the live service), #164, #285. #10 is not closed; it stays open for mail delivery.

**Open gates**

| Gate | State | What is left | Who |
| --- | --- | --- | --- |
| #95 Campus route | Open | Campus route to the site | DCS |
| #96 Port 80 | Open | Port 80 redirect | DCS |
| #99 Mail relay | Open | Mail relay. Without mail, invitations and reports do not arrive by e-mail (#10, #140, #141). | DCS |
| #23 Alerts | Open | A receiver for alerts | Owners |
| #11 Templates | Open | Templates | Academic Section |
| #12, #139 Sessions | Open | Sessions with office staff and first-time users | People |
| #138 Rehearsal | Open | One-hour rehearsal | People |
| #117 First group size | Open | Size of the first group | People |
| #53, #93 Word files | Open | One file in Microsoft Word | People |
| #182 Hindi keyboard | Open | A real Hindi keyboard | People |
| #142, #104 Safari and iPhone simulator | In work | Safari and iPhone simulator | — |
| #19 Git access | In work | Git access, switched off | — |

**Decision:** The owners take it. From the technical side, nothing found blocks a first group of up to 100 people at once, apart from the campus route (#95), if people on campus cannot reach the site, and mail (#99), if invitations by e-mail are wanted from the start.

The release checklist for 2–16 December 2026: every launch gate with its
status, its evidence and what still blocks it. The decision is to be taken
between 13 and 16 December.

**This copy:** draft of 12 December 2026, 05:00 UTC, with the newest section, **Status on 25 December 2026**, at the top and the earlier sections kept below. It was written from GitHub, the ghcr.io registry, the repository and the issue comments. Nothing
was run on the Institute server, and nobody signed in to the site for this
update. Update the status column as gates close, and add the final decision
at the end. The 10 December draft is in the history of this file.

**Status on 12 December:** **hold.** #229 is deployed, and the PUT and DELETE
gate (#231) is closed. Five gates that a launch to students cannot do without
are still open (see [Before any launch](#before-any-launch)). Each one has a
named owner and a short path to closing it.

**Status on 18 December:** **hold.** Campus launch remains on hold, and a
reduced off-campus scope is also not ready because #99 (support mailbox and
SMTP) and #164 (proxy limits, `.log` 403s, `socket.io` `xhr-polling` POST 403s
and ModSecurity rule 200004) remain open. See
[Status on 18 December 2026](#status-on-18-december-2026). The 12 December
record below is kept intact.

**Status update on 19 December:** **hold.** The remaining `#164` app blockers (`.log`
compile-log 403, `socket.io` `xhr-polling` POST 403, `${...}`/`$(...)` JSON
body 403, ModSecurity rule 200004 / body patterns on uploads, filename `403`
rules and uploads above 12 MB) are bypassed app-side and merged to `staging`:
#297 (`9f9cdc1138`, staging deploy CI run 50409750579), #298
(`2f36b5b4b4`, staging deploy CI run 50412736295), #299
(`c0c1eda8bb`, staging deploy CI run 50421059075), #300 (`3b61d5f442`,
staging deploy CI run 50423695754) and #302 (`a09cae821852`, PR CI run
50472129783, staging deploy CI run 50473368534). After laptop-to-proxy timeouts
blocked checks from 23:25 UTC on 18 December, live smoke, authenticated bypass
verification and the `#49` panel repeat passed on 19 December on `3b61d5f4429c`,
and residual bypass verification passed on `a09cae821852` (encoded upload
metadata/filenames, 20 MiB chunked upload with matching SHA-256, and per-email
login limiter). Chunking now supports `MAX_UPLOAD_SIZE=50` MiB under the proxy's
12.5 MiB request limit, and the login limiter is keyed by email behind the
shared proxy IP. `#99` (SMTP/support mailbox) remains the open external blocker
keeping reduced off-campus scope not ready. See
[Status on 19 December 2026](#status-on-19-december-2026).

## Candidate

| | |
| --- | --- |
| Running on the server | `f9143f0`, the head of `staging`. The site's Report a problem page showed the version `f9143f0199af` on 11 December between 12:57 and 13:02 UTC (#98, #116, #141). #229 is deployed: the site sends HSTS (10 Dec, 14:25 UTC) and `methodOverride: true` (11 Dec). |
| Candidate | `staging` at `f9143f0199afef0578cf041c87a270f544a24e7b`. Since the 10 December draft it adds #229, #232, #233, #88 (campus LDAP, off), #230, #234, #235, #228, #203 and #72. |
| Published image | `ghcr.io/acadsecy/iitmandi-latex-server:f9143f0199afef0578cf041c87a270f544a24e7b`, repository digest `sha256:2cc8b6ce0fefaecbdaedc14ce3b6912e49b70b3a67b04c55287488444f5f8354`, read from ghcr.io and checked by hash. The compile image is unchanged from the 2 December baseline (`sha256:187c816413c010ad332d7b6f9b193342a4c7fcc96baf6083c9410e81dd69dbd0`). |
| Checks | Server image, Build and check, on the push: [48727166876](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48727166876), success. The checks on each merged pull request's head and the last CI run are in [release-candidate-100.md](release-candidate-100.md). |
| Left for the candidate | The host's own digest and commit (#100). If `staging` moves before the decision, the candidate moves with it, and #100 and #113 are repeated. |

The decision names the digest the host reports, not the tag.

The host followed `staging` to `f9143f0` within hours of its publication.
That needs GitHub and ghcr.io from the host, whether the timer did it or
`deploy.py --commit`. The outbound network that #25 waited for therefore
looks fixed. `journalctl -u iitmandi-latex-deploy.service` on the host will
show which it was.

## Evidence by checklist item

Status key:

- **Done:** evidence posted on the issue.
- **Ready:** the work is written; it needs the run or the deployment.
- **Open:** not started or no evidence yet.
- **Blocked:** waiting on something outside the owner's control.

### 1. Audience, hostname, HTTPS and sign-in

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #95 Hostname from campus and off campus | Aditya | Ready | Off campus: `/status` 200 in 0.9 s, `/login` 200 (10 Dec). Left: `dig` and the same request from a campus machine, and `dig` from a home or mobile connection. The cloud networks used so far resolve names through their own proxy, so they cannot give the DNS answer. |
| #96 Certificate chain and redirects | Aditya | Ready | Chain verifies (GoDaddy, TLS 1.3, valid to 19 May 2027). HSTS `max-age=31536000` is sent since #229 (10 Dec, 14:25 UTC). The app's redirects go to `https://latex.iitmandi.ac.in/login`. Left: the port 80 redirect from a campus machine and from a phone on mobile data, and opening the site once in a mobile browser. |
| #98 First administrator and recovery access | Aditya | Ready | Disposable stack (10 Dec): bootstrap, ordinary account and three recovery paths pass. Release hostname on `f9143f0` (11 Dec): signed out, ordinary account and admin all as expected. There are 2 admins: the operations test account (LDAP) and a local-password account on a test domain that cannot receive mail. Left: recovery path A on the host, a record of who has shell access, and a named person as second admin. |
| #97 Campus LDAP | — | Deferred | Out of this release. #88 merged on 10 Dec; its provider is off unless `compose/campus-ldap.env` is installed, and no deployment installs it. Sign-in is the server's own directory and local accounts. |
| Login at scale (found in #138) | Aditya | Open | Behind the proxy, all logins probably share one limit of 20 a minute (G3 in the tabletop pack). Confirm on the host before a cohort signs in at once. |
| #117 Launch cohort size | Aditya | Open | Depends on a load test on the server (#22). The limits in force are not certain: `server.env` sets 15 editors (25 at most) and 4 compile slots, but the host has its own `docker-compose.override.yml`. The #118 record calls it "the live capacity override: 8 compile slots". If it is `operations/capacity.override.yml`, the limits are 100 editors (200 at most), 8 slots and 500 MB storage. Read the effective values on `/admin/capacity` or with `printenv` on the host. |

Public site settings, read from the login page on 10 December: the site URL
is `https://latex.iitmandi.ac.in`, set by `site-url.env`. The support address
is on the reserved `.test` domain. `server.env` at `f9143f0` still sets it;
see item 3.

### 2. Projects, compiles, browsers and collaboration

The rows owned by Aryan and Ayush were updated from issue and pull request
states only. Their owners should correct them.

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #149 Timed post-deployment smoke check | Aditya | Blocked | `smoke-check.py` is merged. The 7 December read-only run failed the support row (mailbox on `.test`). Left: a run on the deployed candidate with `--expect-commit` and `--expect-digest` (values in [release-candidate-100.md](release-candidate-100.md)), then one after the first monitored period. The support row fails until item 2 below is done. |
| Compile log through the proxy (#164) | DCS, via AcadSecy | Blocked | The proxy answers 403 to every URL ending in `.log`, including the compile log. On the public address the logs pane is empty and LaTeX errors are not shown or marked ([release-hostname-checks.md](release-hostname-checks.md#the-proxy-refuses-the-compile-log)). The narrow rule for DCS is in the server README, under "Compile log". |
| Uploads refused by the proxy (#164) | DCS, via AcadSecy | Blocked | Some ZIPs are refused (403) because of their content (rule 200004) or their name, such as `zip timing 109.zip`. The request is on #164. |
| #43 Missing assets and last valid PDF | Aryan | Ready | #55 merged. Left: the four acceptance screenshots on the running server. |
| #60 / #102 Stopped and timed-out compiles | Aryan | Ready | #61 merged. Left: repeat on the deployed build. |
| #101 Recovery after correcting the source | Aryan | Open | No record yet. |
| #123 PDF and output downloads | Aryan | Ready | Plan approved 8 Dec. Left: the hash table with build IDs. |
| #139 First-time participant | Aryan | Ready | Plan approved: two participants, desktop and phone. |
| #126 Removed collaborator loses access | Ayush | Done | Closed 11 Dec. Passed on the release hostname after #229. |
| #17 Share links are view-only | Ayush | Ready | SL-23 passed in #203 (merged 11 Dec). The issue is still open. |
| #16 Comments, track changes, Reviewer role | Ayush | Ready | Record merged in #72 (30 of 30 manual checks pass). The issue is still open. |
| #45 Source ZIP round trip | Ayush | Ready | #59 and #62 merged. Left: repeat on the deployed build with its SHA. |
| #141 Invitation and access emails | Ayush | Blocked | Needs mail (#99). The site URL the links are built from is correct. The build under test is `f9143f0`. |
| #104 / #27 Mobile editing | Ayush | Open | No record yet. |
| #142 Firefox and Safari | Ayush | Open | No record yet. |
| #51 Disconnect and reconnect | Aditya | Ready | #77 merged. The matrix ran on the release hostname on 11 Dec ([reconnect-51.md](reconnect-51.md#release-hostname-11-december)). The fix for an edit saved under another member's name is in #236, open. |

### 3. Recovery, capacity and the people who respond

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #24 / #114 Restore onto a replacement host | Aditya | Ready | Drill done and written up (`docs/restore-drill.md`). Left: repeat on a separate machine from a scheduled backup. |
| #115 Encrypted recovery copy off the host | Aditya | Blocked | Backups are same-host only and not encrypted. No approved destination yet; the backup owner and DCS have to name one. |
| #113 Rollback rehearsal | Aditya | Ready | Record complete with all four smoke results. Left: repeat for the final candidate. Between `f9143f0` and any build from #88 (`035cc91`) on, the README's rollback check prints nothing. Against a build before #88, such as `f69f728` or #229's `21a315c`, it lists the `campusLdapId_1` index migration and an optional `campus-ldap.env` line in `docker-compose.yml`. The README says the index can stay. |
| #119 Interruption during a deployment | Aditya | Ready | Measured: about 40 s quiet, over 3 min busy. Left: choose a deployment window; the timer deploys at any hour today. |
| #22 Load test | Aditya | Ready | Tool written and checked locally (c20fb31). Left: an announced run on the server; its result sets #117. |
| #23 Alerts reach a person | Aditya | Open | Alert code merged in #229, and the paused-container check in #232. `deploy.py` does not install `monitor.py`, so the host has whichever copy was installed by hand. No destination or responder chosen; alerts reach only the journal. |
| #118 Disk runway | Aditya | Ready | Inventory and thresholds recorded. Left: the owner accepts the thresholds, and names a second responder and the ZFS pool administrator. Alerts need #23. |
| #137 Stale capacity readings | Aditya | Ready | Merged in #215 and checked on a disposable stack. Left: stop one feed on the deployed server and record what an admin sees. |
| #10 / #140 Support reaches a person | Aryan | Blocked | The site's support address is on the reserved `.test` domain, which cannot receive mail. A monitored mailbox is needed. DCS answers sign-in problems. |
| #99 Mail through the approved relay | Aditya | Blocked | `smtp-check.mjs` merged in #229. Waiting for approval of the relay, sender and recipient. |
| #138 Incident tabletop | Aditya | Ready | Pack written. G1 (#233) and G2 (#232) are fixed in `f9143f0`. Left: the hour with all three owners; G3, G4, G6 and G7, and the rest of G5. |
| #116 Migrated inventory | Aditya | Done | Reconciled on the release hostname on 11 Dec: 5 users and 10 migrated projects, as in the 29 October record. All 10 projects open with files and history. The issue can be closed. |

### 4. The decision itself

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #100 Candidate image and checks | Aditya | Ready | `f9143f0` recorded from GitHub and ghcr.io ([release-candidate-100.md](release-candidate-100.md)). Left: the host's commit and digest. |
| #231 PUT and DELETE through the proxy | Aditya | Done | Closed 11 Dec. All five signed-in checks pass through the proxy. |
| #25 Deployment acceptance | Aditya | Blocked | The host now reaches GitHub and ghcr.io (see Candidate). Left: mail (#99), the HTTP redirect (#96) and first admin access (#98). |

## Before any launch

The gates without which students would hit failures nobody hears about:

1. ~~**Deploy #229.**~~ Done on 10 December. PUT and DELETE work through
   the proxy (#231 closed).
2. **A real support mailbox.** Set `OVERLEAF_ADMIN_EMAIL` to a monitored
   address and check one report arrives (#10, #140, #149). On the host this
   needs no code change. `compose/site-url.env` is read after `server.env`,
   and deployments do not replace it. Add the line there, then recreate the
   app in a quiet period.
3. **A named responder who receives alerts.** Set an alert destination (#23)
   and run the tabletop (#138) so that it is clear who pauses and who
   reverts.
4. **The login limit checked** before any class signs in together (#138,
   G3).
5. **A timed smoke record on the deployed candidate** with its commit and
   digest (#149, #100).
6. **The compile log through the proxy** (#164). Without it, students see no
   LaTeX errors on the public address. If DCS cannot change the rule before
   the decision, the decision has to say so in its scope.

Then the scope is set by what has passed:

- the cohort size by the load test, and the limits in force (#117);
- mobile by #104 and #27;
- off-host recovery by #115.

A gate that is still open on 16 December either holds the launch or comes
out of the scope by name in the decision below.

## Status on 18 December 2026

**Base:** `public/staging` at `c70eae02360b94419d1afc4ca0e1bc48ab7c579f`.

**Current decision on 18 December:** **hold** for the campus launch. A reduced
off-campus scope is also **not ready** because #99 and #164 remain open. The
final sign-off lines under [Decision](#decision) are left open for Aditya,
Aryan and Ayush.

Additional status values used in this update alongside the 12 December key:
**Partial** (some checks passed; remaining items listed) and **Deferred** (out
of this release).

### Candidate and running builds (18 December)

| | |
| --- | --- |
| Running on the public site | `c70eae02360b94419d1afc4ca0e1bc48ab7c579f` (`public/staging`, merged PR #295 for prepared Markdown/HTML download 404 recovery). CI run `50361290790` passed. Public `/report-problem` reported `c70eae02360b` at 21:14 UTC. |
| Earlier build verified in detail | `6fb4413d1920be214503c86d3610b9083de18c5b`, digest `sha256:9087f2a800e6bb4131dbb79d6bf611b7da1b40b6ccf4c510a164deda58bea281`, deployed 17:14:08 UTC. |
| Candidate record (#100) | Recorded for commit `6fb4413d19`: CI runs `50341169939` and `50343820703`, host digest `sha256:9087f2a8...`, compile base `sha256:187c8164...`. |
| Compile image (#153) | Matches pinned base; `pdfTeX 3.141592653-2.6-1.40.29 (TeX Live 2026)`. |

### Closed and passing on 18 December

| Gate / issue | Status | Record |
| --- | --- | --- |
| #100 Candidate image and checks | Done | Commit `6fb4413d19`, CI runs `50341169939` and `50343820703`, host digest `sha256:9087f2a8...`, compile base `sha256:187c8164...`. |
| #153 Compile image | Done | Matches pinned base; `pdfTeX 3.141592653-2.6-1.40.29 (TeX Live 2026)`. |
| #109 Live collaboration | Done | 1 WebSocket each, 0 long-polling, edit 0.4 s, 90 s idle, edits after idle 0.3 s, upload/ZIP/PDF, no login loop; earlier 2.1 MiB ZIP test passed. |
| #137 Stale capacity readings | Done | Closed/passing on 18 December. |
| #6 Compile timeout script | Done | Closed/passing on 18 December. |
| #168, #176, #179, #180, #181, #183 | Done | Closed/passing on 18 December. |
| #246, #249, #252, #258, #262, #261, #266, #265, #260, #13 | Done | Closed/passing on 18 December. |
| #127–#130 | Done | Deployed verification reports accepted. |

### Evidence and gate status on 18 December

#### 1. Audience, hostname, HTTPS and sign-in

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #95 Hostname from campus and off campus | Aditya | Blocked | From campus host, `latex.iitmandi.ac.in` resolves `14.139.34.12` via `10.36.145.1`; port 443 gets connection refused in 3 ms, port 80 times out after 8 s. Off-campus HTTPS returns 200. Named dependency: DCS / Institute proxy/route. |
| #96 Certificate chain and redirects | Aditya | Partial | GoDaddy wildcard `*.iitmandi.ac.in` chain verifies, valid to 19 May 2027. HTTPS redirects stay on hostname. Port 80 gives no answer (timeout from campus, `000` off campus). Left: phone mobile-data browser check not done. |
| #98 First administrator and recovery access | Aditya | Partial | Standard account `b25255` redirected to `/restricted` for `/admin` and `/admin/user`, `403 admin_required` for `/admin/capacity`. Local admin works. Recovery path A rehearsed with throwaway admin created by `create-user.mjs --admin`: activation URL from script output (no mail transport), password set, `/admin` 200, deleted via `POST /admin/user/<id>/delete` -> 200 `deletedAt`, login then refused. `docker` group has only the deploy user; `sudo` group has only `ubuntu`; the deploy user cannot `sudo`. Left: name a second admin, root list `/etc/sudoers.d`. |
| #97 / #110 / #111 Campus LDAP | — | Deferred / Blocked | `users.iitmandi.ac.in` resolves `10.8.1.8`; plain LDAP 389 only, StartTLS result code 2, LDAPS 636 timeout. Sign-in stays local accounts + invites. Campus provider off unless `compose/campus-ldap.env` installed (no deployment installs it). |
| #117 / #22 Launch cohort size and load test | Aditya | Open | Limits confirmed on host override: 100/200 editors, 8 compile slots, 500 MB storage, 15% reserve, 2 paused. `compose/server.env` has older 15/25 editors, 4 slots, 50 MB, but override is what container sees. Announced 15-user load test and cohort/stop threshold still needed. |

#### 2. Projects, compiles, browsers, smoke checks and proxy

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #149 Timed post-deployment smoke and deep checks | Aditya | Partial | Host smoke record `smoke-20261218T174116Z` passed `origin`, `origin editor` and `release`; `public`/`editor`/`support` from campus failed due to #95. Off-campus browser deep check (17:45–17:50 UTC) passed all timed steps: sign-in 1.2 s, second account, create 3.3 s, auto compile 200, edit saved 3.0 s, compile+PDF 2.0 s, PDF 0.3 s, upload 1.2 s, ZIP 1.5 s, history 0.8 s, share 8.4 s, delete 2.2 s; support mailbox failed (#99); console showed only known `output.log` 403 (#164). Off-campus smoke checks at 18:02:02 and 18:32:30 UTC: public status PASS, logged-out WebSocket PASS, compile+PDF PASS, public release version PASS; test-account editor session FAIL due to Apache 403 on `socket.io` `xhr-polling` POST (#164); support FAIL due to `iitmandi-latex.test` (#99). Second check after monitored period done at 18:32:30–18:32:39 UTC. Post-deployment off-campus smoke check on `c70eae02360b` at 21:19:49–21:19:58 UTC: public status PASS (200, 258 ms), logged-out WebSocket PASS, compile+PDF PASS (2802 ms, 216 KB, 604 ms), public release version PASS `c70eae02360b`; editor test-account FAIL (`xhr-polling` 403 Apache, #164); support FAIL (`.test` mailbox, #99). |
| #164 Proxy limits and WAF refusals | DCS, via AcadSecy | Open / Blocked | Live logged-in meta `maxUploadSize` `12582912` (12 MB); 1.3 KB ZIP upload 200 `nginx/1.24.0`; 12.2 MiB ZIP -> 413 `nginx` (`client_max_body_size 12m`); 13.5 MiB ZIP -> 413 `Apache` (recorded Apache limit 13,107,200 bytes / 12.5 MiB, above the app's 12 MB); `.log` URLs 403 Apache; `socket.io` `xhr-polling` POST 403 Apache while WebSocket editor works; ModSecurity rule 200004 refuses some valid ZIPs; request bodies containing `${...}` / `$(...)` return Apache 403 (rule ID not identified); #294 base64 workaround is live; `PUT`/`DELETE` need `?_method=PUT|DELETE` with CSRF header. |
| #91 / #143 / #144 / #131 Conversion pilot | — | Open | Conversion pilot stays off (`CONVERSION_PILOT_ENABLED` unset on server). #295 merged/deployed `c70eae02`, but prepared conversion routes gated by `enablePandocConversions`, so live 404-message check awaits pilot test window. Remaining: test window / benchmark approval. |
| #50 GitHub Sync | — | Open | Off; needs disposable GitHub App decision and pilot. |
| #49 Project health panel | — | Open | Last item is repeat on release hostname after `.log` proxy fix (#164). |
| #21 / Track C issues | Ayush | Open | #21 is umbrella; Track C issues remain Ayush's. |

#### 3. Recovery, capacity, monitoring and mail

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #99 Mail through the approved relay | Aditya | Blocked | Support mailbox still `iitmandi-latex.test` (reserved `.test`), no approved SMTP relay/sender/recipient. `smtp-check.mjs` ready. Named dependency: DCS / Institute SMTP. |
| #23 / #161 Alerts reach a person | Aditya | Open | `monitor.py` installed, no `/srv/iitmandi-latex/operations/alert.env`, `alerts []`, no destination, no named responder. Stale-capacity check #137 verified. |
| #138 Incident tabletop | Aditya | Open | Tabletop not held; compile slots 8; G3 still open (single proxy client IP; `OVERLEAF_TRUSTED_PROXY_IPS` unset; proxy source address/logs needed from DCS); G1/G2 fixes deployed; G5 needs `monitor.py` running + destination. |
| #118 Disk runway and host health | Aditya | Open | Disk 2.8% used, 3,403–3,405 GiB free, memory available 97%, backup age 19.4–20.4 h, failed backups `[]`, alerts `[]`, healthy `true`. Thresholds acceptance, second responder and ZFS pool admin needed. |
| #115 / #24 Encrypted recovery copy off the host | Aditya | Blocked | Backups local only, `off_host_backup false`, 7 scheduled snapshots on host, latest `20261217T214501Z`. Approved encrypted off-host destination/owner missing. |
| #114 Restore onto a replacement host | Aditya | Open | Separate-host restore from scheduled backup not repeated. |
| #119 Interruption during a deployment | Aditya | Open | Measured 18 Dec: Recreate 17:13:27 UTC, Recreated 17:13:52, Started 17:13:53, live 17:14:08 -> about 41 s. Deployment window still undecided. |
| #113 Rollback rehearsal (current candidate) | Aditya | Open | Needs agreed window / named person. |
| #157 Replacement-host reboot | — | Open | Needs agreed window / named person. |
| #159 Redis restart | — | Open | Needs agreed window / named person. |
| #163 Compile scratch timings | — | Open | Needs agreed window / named person. |

### Proxy outages observed on 18 December

- **18:11:40–18:14:50 UTC:** `14.139.34.12:443` connection refused from both off-campus and campus. At 18:14:43 UTC, host origin `http://127.0.0.1:8080/status` answered 200 in 12 ms and `health.json` showed all four containers running and healthy. Public HTTPS returned 200 at 18:15:01 UTC.
- **Around 17:00 UTC:** earlier proxy outage observed too.

### Current decision summary (18 December)

- **Campus launch:** **hold.** Campus reachability fails (#95), and open blockers remain across proxy, mail, monitoring, backups, capacity, admin and rehearsal items.
- **Reduced off-campus scope:** **not ready.** #99 and #164 remain open.
- **Final sign-off:** left open in [Decision](#decision) for Aditya, Aryan and Ayush.

## Status on 19 December 2026

Supersedes the live status in the 18 December section above (kept intact for history).

**Base:** `public/staging` at `a09cae82185230f65a3ca9b36b016625afee8645` (merged PRs #297 `9f9cdc1138`, #298 `2f36b5b4b4`, #299 `c0c1eda8bb`, #300 `3b61d5f442` and #302 `a09cae821852`; staging deploy CI runs `50409750579`, `50412736295`, `50421059075`, `50423695754` and `50473368534` all passed; PR #302's PR CI run `50472129783` passed). Live site reports `a09cae821852`.

**Current decision on 19 December:** **hold** for the campus launch; reduced
off-campus scope is also **not ready** because `#99` (support mailbox/SMTP)
remains open. `#164`'s app-path blockers are bypassed and live-verified (including
encoded upload metadata/filenames, chunked uploads up to 50 MiB, and the
email-keyed login limiter for G3); residual DCS asks are `PUT`/`DELETE`
confirmation, proxy/network reachability, trusted proxy IP/logs for audit,
LDAP TLS and SMTP. The final sign-off lines under [Decision](#decision) remain
open for Aditya, Aryan and Ayush.

### Live verification on 19 December

All checks ran through `https://latex.iitmandi.ac.in` using the test account.

- **Public smoke ([`smoke-20261219T075426Z.md`](evidence/smoke-20261219T075426Z.md), [`.json`](evidence/smoke-20261219T075426Z.json); 19 Dec 2026 13:24:26–13:24:35 IST / 07:54:26–07:54:35 UTC, public HTTPS only):** exit `16`, failing only on `support`.

  | Check | Result | Evidence |
  | --- | --- | --- |
  | Public web status | PASS | HTTP `200` `"web is alive (web)"` in `283 ms`; certificate valid until `2027-05-19` |
  | Editor (logged-out WebSocket) | PASS | Handshake HTTP `200` in `287 ms`; WebSocket connected in `376 ms`, logged-out session refused |
  | Editor (test-account WebSocket) | PASS | Signed in, joined as owner, opened main doc (`117` lines, version `0`), edit+undo version `2`, `3471 ms` total (previously failed on `xhr-polling` `403`) |
  | Compile + PDF download | PASS | Compiled in `3096 ms`; PDF `216 KB` downloaded in `809 ms` |
  | Support | FAIL | Page `200` in `305 ms`, mail link still `iitmandi-latex.test` (`#99`) |
  | Release | PASS | Public site reports `3b61d5f4429c` |

- **Authenticated proxy-bypass verification ([`live-bypass-verification-20261219.json`](evidence/live-bypass-verification-20261219.json)):**
  - **Compile-log alias:** compile status `success`, logical path `output.log`, type `log`; `/project/:id/user/:id/build/:build/compile-log` returned HTTP `200` from `nginx/1.24.0 (Ubuntu)` (`text/plain`, `17,960` bytes starting `"This is pdfTeX"`), while legacy `/output/output.log` returned HTTP `403` Apache.
  - **Encoded JSON body:** `POST /project/:id/rename` with `${1:x}` and `$(id)` returned HTTP `403` Apache raw, and HTTP `200` `nginx` as base64 `{"payload":"..."}` with `X-Overleaf-Body-Encoding: base64`, changing the project name to the risky string (restored afterwards).
  - **Encoded upload:** `POST /project/:id/upload?folder_id=:root` multipart `qqfile` containing a long `--aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` line and `${1:x} $(id)` returned HTTP `403` Apache raw, and HTTP `200` `nginx` base64-encoded with `X-Overleaf-Upload-Encoding: base64` (`{"success":true,"entity_id":...}`) with downloaded content matching the original `60` bytes.
  - **Cleanup:** probe project deleted afterwards (`_method=DELETE` -> `200`, no longer listed).
- **Project health panel (`#49`) live repeat ([`project-health-panel-49.md`](project-health-panel-49.md#release-hostname-19-december)):** headless Chromium with fresh [`fixtures/project-health-49`](fixtures/project-health-49) ZIP (without `main-biblatex.tex`); compile succeeded, `/compile-log` returned `200` `nginx` (`12,281` bytes; legacy `.log` `403` Apache unchanged), the panel reached `"Checked the whole log of the last compile."` and listed all five planted findings (`missing2020`, `sec:nowhere`, `tab:summary`, `sec:overview`, `shared2019`; `fig:pipeline` not reported), and all six checks passed; project deleted afterwards (`200`, no longer listed).
- **Residual proxy bypasses ([`live-proxy-residual-bypass-20261219.json`](evidence/live-proxy-residual-bypass-20261219.json), 11:17–11:21 UTC on `a09cae821852`; PR #302, PR CI run 50472129783, staging deploy CI run 50473368534):**
  - **Encoded upload metadata/filename:** raw filenames `zip raw-probe.bin` and `a; ls.bin` returned `403` Apache; encoded `zip encoded-probe.bin` (`X-Overleaf-Upload-Metadata-Encoding: base64`) returned `200` `nginx` with matching downloaded content; encoded metadata + risky body (`61` bytes with `${1:caption}` and a long `--` line, `relativePath='zip folder'`) returned `200` `nginx` with matching download.
  - **Chunked 20 MiB upload:** four base64 chunks (`6, 6, 6, 2` MiB raw -> `8,388,608/8,388,608/8,388,608/2,796,204` bytes) to `POST /upload-chunk` all returned `200` `nginx`; finalize returned `200` `nginx`; downloaded `20,971,520` bytes SHA-256 matched the original (`3bf528a0d42a848e9b1e0e72b5fcfb1f9b7e3c2de2986b879212f767843372b0`). Chunking supports `MAX_UPLOAD_SIZE=50` MiB under the proxy's 12.5 MiB request limit.
  - **Encoded JSON rename:** raw `Probe; ls` returned `403` Apache vs `200` `nginx` with `X-Overleaf-Body-Encoding: base64` (renamed and restored).
  - **Per-email login limiter:** 21 requests for `limiter-probe-a@example.invalid` returned `20`×`200` then `429` `nginx`; a distinct `limiter-probe-b@example.invalid` returned `200` `nginx` (separate per-email buckets behind the shared proxy IP; G3 mitigation).
  - **Cleanup:** probe project deleted (`200`, no longer listed).
- **Host-side & proxy caveats:** host-side `--origin` and `--expect-digest` smoke rows are still not captured because VPN/SSH was unavailable; public HTTPS works intermittently (retry; connectivity blips ~11:18–11:20 UTC during the residual run, successful on retry).

## Decision

To be filled in between 13 and 16 December.

| | |
| --- | --- |
| Date and time (IST) | |
| Decision | go / reduced scope / hold |
| Commit and image digest | |
| Scope (who, how many, which features) | |
| Gates left out of scope, and why | |
| Smoke record (link and time) | |
| Signed off by | Aditya, Aryan, Ayush |
