# Launch decision record (#94)

The release checklist for 2–16 December 2026: every launch gate with its
status, its evidence and what still blocks it. The decision is to be taken
between 13 and 16 December.

**This copy:** draft of 10 December 2026, 08:45 UTC, written from GitHub and
the public site only. Nothing was run on the Institute server. Update the
status column as gates close, and add the final decision at the end.

**Status on 10 December:** **hold.** Five gates that a launch to students
cannot do without are still open (see [Before any launch](#before-any-launch)).
Each one has a named owner and a short path to closing it.

## Candidate

| | |
| --- | --- |
| Running on the server | The timer follows `staging`, now `f69f728`; the host's `deployed-commit` file is the confirmation. No `methodOverride` and no HSTS header on the public site at 08:41 UTC, so #229 is not deployed. |
| Candidate | #229, the 18 merged-back pull requests plus the #13, #231, #22 and #138 commits. The head is `2ea6cab`. Its server image changes stopped at `ef1869d`; the commits after that add only `tools/load-test/` and documentation. |
| Published image | `ghcr.io/acadsecy/iitmandi-latex-server:ef1869d7fc6772c20e999dc9221cfb5f79127727` ([run 48480772729](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48480772729)). The compile image is unchanged from the 2 December baseline (`sha256:187c816413c010ad332d7b6f9b193342a4c7fcc96baf6083c9410e81dd69dbd0`). |
| Checks | ef1869d: CI and Build and check pass. c20fb31: CI ([48505060443](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48505060443)) and Server image ([48505062895](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48505062895)) pass. |
| Blocking the merge | One approval from someone other than the last pusher. |

Record the digest the host reports after deployment in #100. The decision
names that digest, not the tag.

## Evidence by checklist item

Status key:

- **Done:** evidence posted on the issue.
- **Ready:** the work is written; it needs the run or the deployment.
- **Open:** not started or no evidence yet.
- **Blocked:** waiting on something outside the owner's control.

### 1. Audience, hostname, HTTPS and sign-in

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #95 Hostname from campus and off campus | Aditya | Ready | Off campus: `/status` 200 in 0.9 s, `/login` 200 (10 Dec). Left: `dig` and the same request from a campus machine and a home or mobile connection. |
| #96 Certificate chain and redirects | Aditya | Ready | Chain verifies (GoDaddy, TLS 1.3, valid to 19 May 2027); the app's redirects stay on the hostname. Left: HSTS after #229 deploys; port 80 redirect untested. |
| #98 First administrator and recovery access | Aditya | Open | No record yet. |
| #97 Campus LDAP | — | Deferred | Out of this release. Sign-in is the server's own directory and local accounts. |
| Login at scale (found in #138) | Aditya | Open | Behind the proxy, all logins probably share one limit of 20 a minute (G3 in the tabletop pack). Confirm on the host before a cohort signs in at once. |
| #117 Launch cohort size | Aditya | Open | Depends on a load test on the server (#22). Until then the server's own limit applies: 15 editors at once, 25 at most. |

Public site settings, read from the login page on 10 December: the site URL
is `https://latex.iitmandi.ac.in`, set by `site-url.env`. The support address
is `admin@iitmandi-latex.test`; see item 3.

### 2. Projects, compiles, browsers and collaboration

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #149 Timed post-deployment smoke check | Aditya | Blocked | `smoke-check.py` is merged. The 7 December read-only run failed the support row (mailbox on `.test`). Left: a run after the rollout with `--expect-commit` and `--expect-digest`, then one after the first monitored period. |
| #43 Missing assets and last valid PDF | Aryan | Ready | #55 merged. Left: the four acceptance screenshots on the running server. |
| #60 / #102 Stopped and timed-out compiles | Aryan | Ready | #61 merged. Left: repeat on the deployed build. |
| #101 Recovery after correcting the source | Aryan | Open | No record yet. |
| #123 PDF and output downloads | Aryan | Ready | Plan approved 8 Dec. Left: the hash table with build IDs. |
| #139 First-time participant | Aryan | Ready | Plan approved: two participants, desktop and phone. |
| #126 Removed collaborator loses access | Ayush | Blocked | The removal is refused by the Institute proxy (PUT/DELETE, #231). Fixed in #229. Left: repeat after it deploys, or on the campus address `:8080` now. |
| #17 Share links are view-only | Ayush | Blocked | Same proxy refusal as #126. |
| #16 Comments, track changes, Reviewer role | Ayush | Open | No record yet. Deleting a comment uses DELETE, so it needs #229 deployed. |
| #45 Source ZIP round trip | Ayush | Ready | #59 and #62 merged. Left: repeat on the deployed build with its SHA. |
| #141 Invitation and access emails | Ayush | Blocked | Needs mail (#99). The site URL the links are built from is correct. |
| #104 / #27 Mobile editing | Ayush | Open | No record yet. |
| #142 Firefox and Safari | Ayush | Open | No record yet. |
| #51 Disconnect and reconnect | Aditya | Ready | Short-outage baseline passed (19 Nov). Draft #77 still needs the scenarios on the issue. |

### 3. Recovery, capacity and the people who respond

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #24 / #114 Restore onto a replacement host | Aditya | Ready | Drill done and written up (#229). Left: repeat on a separate machine from a scheduled backup. |
| #115 Encrypted recovery copy off the host | Aditya | Open | Backups are same-host only. No approved destination yet. |
| #113 Rollback rehearsal | Aditya | Ready | Record complete with all four smoke results. Left: repeat for the final candidate (`f69f728` → the candidate; no migrations, no compose change). |
| #119 Interruption during a deployment | Aditya | Ready | Measured: about 40 s quiet, over 3 min busy. Left: choose a deployment window; the timer deploys at any hour today. |
| #22 Load test | Aditya | Ready | Tool written and checked locally (c20fb31). Left: an announced run on the server; its result sets #117. |
| #23 Alerts reach a person | Aditya | Open | Alert code in #229. No destination or responder chosen; alerts reach only the journal. |
| #10 / #140 Support reaches a person | Aryan | Blocked | The site's support address is `admin@iitmandi-latex.test` (public login page, 10 Dec), which cannot receive mail. A monitored mailbox is needed. DCS answers sign-in problems. |
| #99 Mail through the approved relay | Aditya | Blocked | Relay check in #229. Waiting for approval of the relay, sender and recipient. |
| #138 Incident tabletop | Aditya | Ready | Pack written (#229, 2ea6cab), with seven gaps G1–G7. Left: the hour with all three owners. |

### 4. The decision itself

| Gate | Owner | Status | Evidence and what is left |
| --- | --- | --- | --- |
| #100 Candidate image and checks | Aditya | Ready | ef1869d recorded from GitHub. Left: the host's digest after deployment. |
| #231 PUT and DELETE through the proxy | Aditya | Ready | Fix and image ready. Left: deploy, then the logged-out check on the issue. |
| #25 Deployment acceptance | Aditya | Blocked | Outbound network for the deploy poller on the host, mail (#99), first admin (#98). |

## Before any launch

The five gates without which students would hit failures nobody hears about:

1. **Deploy #229** (needs one approval). Without it, file and comment
   deletes, collaborator removal, share-link changes and other PUT/DELETE
   actions fail at the Institute proxy (#231). #17, #126 and #16 cannot be
   finished before it.
2. **A real support mailbox.** Set `OVERLEAF_ADMIN_EMAIL` to a monitored
   address and check one report arrives (#10, #140, #149).
3. **A named responder who receives alerts.** Set an alert destination (#23)
   and run the tabletop (#138) so that it is clear who pauses and who
   reverts.
4. **The login limit checked** before any class signs in together (#138,
   G3).
5. **A timed smoke record on the deployed candidate** with its commit and
   digest (#149, #100).

Then the scope is set by what has passed:

- the cohort size by the load test (#117);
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
