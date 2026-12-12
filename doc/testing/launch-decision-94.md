# Launch decision record (#94)

The release checklist for 2–16 December 2026: every launch gate with its
status, its evidence and what still blocks it. The decision is to be taken
between 13 and 16 December.

**This copy:** draft of 12 December 2026, 05:00 UTC. It was written from
GitHub, the ghcr.io registry, the repository and the issue comments. Nothing
was run on the Institute server, and nobody signed in to the site for this
update. Update the status column as gates close, and add the final decision
at the end. The 10 December draft is in the history of this file.

**Status on 12 December:** **hold.** #229 is deployed, and the PUT and DELETE
gate (#231) is closed. Five gates that a launch to students cannot do without
are still open (see [Before any launch](#before-any-launch)). Each one has a
named owner and a short path to closing it.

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
