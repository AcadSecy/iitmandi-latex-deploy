# Share-link verification — Issue #17

Refs #17. Manual results through December 10, 2026; maintainer review follow-up
on the same date. Owner A, unrelated link-only Viewer B and explicitly invited
collaborator C used authorized disposable projects and independent browser sessions.
The harmless fixture used `main.tex`, `notes.txt`, `scratch/` and `SL-BASELINE-001`.

## What was tested

Legacy link joining, normal-URL/dashboard access, live updates, read-only UI,
project operations, sharing disable/re-enable and explicit collaborator roles.
The active matrix contains **24 cases: 24 PASS, 0 INCONCLUSIVE, 0 BLOCKED**.
PASS describes the recorded observation, not a general backend security certification.

| Case | Recorded status | Observed scope and limit |
| --- | --- | --- |
| SL-01 | PASS | owner baseline: create/edit/compile/tree/reload |
| SL-02 | PASS | enable/copy viewer link; explicit invitation needed for editing |
| SL-03 | PASS | logged-out link redirected to login |
| SL-04 | PASS | uninvited B joined as Viewer; ordinary editing unavailable |
| SL-05 | PASS | normal URL retained readable, restricted editor |
| SL-06 | PASS | dashboard entry opened read-only project |
| SL-07 | PASS | owner updates arrived live and survived refresh |
| SL-08 | PASS | typing denied; owner/viewer reload unchanged |
| SL-09 | PASS | create-file/folder/upload controls hidden; original unchanged |
| SL-10 | PASS | Rename hidden; original file unchanged |
| SL-11 | PASS | Delete hidden; original file remained |
| SL-12 | PASS | Settings opened; controls disabled; original unchanged |
| SL-13 | PASS | Share dialog restricted to viewer information/copy/close |
| SL-14 | PASS | independent copy editable; original unchanged; policy pending |
| SL-15 | PASS | source ZIP downloaded; Viewer policy pending |
| SL-16 | PASS | disable sharing: revoked message, reload to dashboard, normal URL denied |
| SL-17 | PASS | fresh unjoined fixture: disabled link/normal URL denied |
| SL-18 | PASS | retained link worked after re-enable; editing denied |
| SL-19 | PASS | explicit Editor invitation with sharing off; edits persisted |
| SL-20 | PASS | named Editor retained editing through viewer link and disable |
| SL-21 | PASS | Manual UI verification (tester-reported); explicit Viewer verified December 9, 2026; earlier Reviewer results preserved |
| SL-22 | PASS | earlier live Editor-to-Viewer downgrade; editing lost and remained lost |
| SL-23 | PASS | December 10 tester-reported UI and Network inspection: all three method-override POST operations returned 204 |
| SL-24 | PASS | December 10 tester-reported legacy readAndWrite-token join; view-only UI, displayed role not independently checked |

SL-21's explicit Viewer subcase passed on December 9: invitation acceptance,
reading and live Owner updates worked; editing, file creation, rename/delete and
settings changes were restricted through the UI. No captures or independent direct
HTTP mutation test were made. Earlier Reviewer verification remains preserved:
opening a viewer link retained Reviewer functionality without granting Editor.
SL-22's earlier live downgrade PASS remains separate from later SL-23 failures.

## Automated verification

Existing mocked unit suites ran on unchanged staging source
`ef2bb8a2640fd293fc07c4828300d623b3c70519`, using Node 24.18.1 / Yarn 4.18.0
in non-root Docker containers with networking disabled, dropped capabilities,
read-only source and no database services or institute credentials.
E/P/F/S means executed/passed/failed/skipped. Historical totals are unchanged:
**1,133 executed, 1,002 passed, 131 failed, 0 skipped**.

| Suite | E | P | F | S |
| --- | ---: | ---: | ---: | ---: |
| `services/web/test/unit/src/Authorization/AuthorizationManager.test.mjs` | 128 | 128 | 0 | 0 |
| `services/web/test/unit/src/Authorization/AuthorizationMiddleware.test.mjs` | 69 | 69 | 0 | 0 |
| `services/web/test/unit/src/Authorization/PrivilegeLevels.test.mjs` | 15 | 15 | 0 | 0 |
| `services/web/test/unit/src/TokenAccess/TokenAccessController.test.mjs` | 54 | 54 | 0 | 0 |
| `services/web/test/unit/src/TokenAccess/TokenAccessHandler.test.mjs` | 51 | 51 | 0 | 0 |
| `services/real-time/test/unit/js/AuthorizationManager.test.js` | 24 | 24 | 0 | 0 |
| `services/real-time/test/unit/js/WebsocketController.test.js` | 123 | 123 | 0 | 0 |
| `services/real-time/test/unit/js/WebsocketLoadBalancer.test.js` | 25 | 25 | 0 | 0 |
| `services/real-time/test/unit/js/DocumentUpdaterController.test.js` | 11 | 11 | 0 | 0 |
| `services/real-time/test/unit/js/DocumentUpdaterManager.test.js` | 22 | 22 | 0 | 0 |
| `services/web/test/unit/src/Collaborators/CollaboratorsController.test.mjs` | 60 | 60 | 0 | 0 |
| `services/web/test/unit/src/Collaborators/CollaboratorsInviteController.test.mjs` | 150 | 149 | 1 | 0 |
| `services/web/test/unit/src/Collaborators/CollaboratorsInviteHandler.test.mjs` | 53 | 53 | 0 | 0 |
| `services/web/test/unit/src/Subscription/LimitationsManager.test.mjs` | 39 | 39 | 0 | 0 |
| `services/web/test/unit/src/Editor/EditorHttpController.test.mjs` | 34 | 34 | 0 | 0 |
| `services/web/test/unit/src/Downloads/ProjectDownloadsController.test.mjs` | 52 | 52 | 0 | 0 |
| `services/web/test/unit/src/Project/ProjectController.test.mjs` | 161 | 31 | 130 | 0 |
| `services/web/test/unit/src/Uploads/ProjectUploadController.test.mjs` | 62 | 62 | 0 | 0 |
| **Overall** | **1,133** | **1,002** | **131** | **0** |

The invitation failure is a fixture/expectation mismatch: the suite's settings
mock omits `enableRegistrationPage`, yielding `/login` rather than `/register`.
Historical ProjectController failures comprise 16 missing-mock errors and 114
timeouts; its 114 unhandled errors overlap the timeout cohort, not extra tests.
On December 10, an external test copy with top-level `beforeEach` stub
`ctx.EditorController.promises.setImageName = sinon.stub().resolves()` passed
161/161 (zero failures/skips, exit 0), removing both failure categories; no permanent
test change is included, and a mock fix belongs in a separate PR.

Reproduction uses the existing isolated runtime, `NODE_ENV=test`,
`REQ_VALIDATION_MODE=enforce`, and the empty external settings override. From
`services/web`, the focused diagnostic command is:

```sh
yarn vitest run --project=Parallel test/unit/src/Project/ProjectController.test.mjs
```

The diagnostic additionally mounts the external stubbed copy over that single
file; this command alone against the original fixture does not imply the passing
result. Exact commands, logs, JSON and exit code remain privately under
`E17/runtime/node24-unit/results/projectcontroller-review-20261210/`.
The original run remains under `project-operations-20261204T093305Z/`.

## Deployment and pending acceptance

Versioned `deploy/server/server.env:21` sets `SHARE_LINKS_CAN_EDIT=false`.
`deploy/server/deploy.py` installs that file, and `deploy/server/docker-compose.yml`
loads it through `env_file`. The maintainer confirms this deployment uses the file;
observed viewer-only link behavior is consistent with that setting. We did not
inspect the running process environment. The token-join controller explicitly uses
`pendingEditor || Settings.shareLinksCanEdit === false` to select view-only access.

Historically the public role-change PUT returned Apache 403 with `text/html` and
"You don't have permission to access this resource." Pending-invite revocation
also failed, with its precise response unverified; accepted-member removal was
not conclusively tested. Direct port-8080 comparison could not connect because
Docker `172.19.0.0/16` captured the destination through its local bridge. This did
not establish server downtime or an institute network block.

The December 10 public deployment uses PR #231's method-override implementation.
After refreshing the browser, the user verified the following through the Share
Project UI on **https://latex.iitmandi.ac.in** (tester-reported observations):

### SL-23 — PASS, December 10, 2026

| Operation | Sanitized request | Status | Result |
| --- | --- | ---: | --- |
| Change collaborator role | POST with `_method=PUT` | 204 | PASS |
| Remove accepted collaborator | POST with `_method=DELETE` | 204 | PASS |
| Revoke pending invitation | POST with `_method=DELETE` | 204 | PASS |

Earlier raw PUT/DELETE requests encountered Apache 403; the newer deployment
successfully processes POST method overrides. No claim is made that Apache itself
was reconfigured. This is user-reported normal-UI and browser Network verification,
not an agent-run live test. No newly approved saved capture is referenced.

### SL-24 — PASS, December 10, 2026

The Owner enabled sharing on a disposable project and privately opened
`/project/<id>/tokens`, where `readAndWrite` was present. Account B opened the
legacy token link, saw the joining page, joined, and could view but could not edit.
This tester-reported view-only UI behavior supports the expected Viewer restrictions.
The Owner's Share dialog was not independently checked for the exact displayed
role, and no direct backend authorization test was performed for this scenario.
The actual token, endpoint response and full token URL are not recorded here.
No new screenshot or recording is approved for publication.

## December 23, 2026 — Post-release authorization regression verification

Maintainer-reported deployment observations: `e14251b378` from [PR #330](https://github.com/AcadSecy/iitmandi-latex-deploy/pull/330)
went live on December 23, 2026, at 15:24 IST. The maintainer compared it with
`f0fb0189ea` using two test accounts and a disposable project. These observations
were not independently repeated for this documentation update; the original
24-case matrix and its historical results above remain unchanged. The distinct
`AR-01`–`AR-05` cases below record that comparison.

With `SHARE_LINKS_CAN_EDIT=false`, old edit links now behave like view links:
link-based access ends when the Owner disables sharing. The server allows Viewers
to start comments but denies moving another person's comment.

| Case | Scenario | Before (`f0fb0189ea`) | After (`e14251b378`) |
| --- | --- | --- | --- |
| AR-01 | Join using an old edit link | View-only | View-only |
| AR-02 | Viewer attempts to move another person's comment | Allowed | Denied |
| AR-03 | Viewer starts a comment | Allowed | Allowed |
| AR-04 | Share-link participant opens project after sharing is disabled | HTTP 200 | HTTP 403 |
| AR-05 | Explicitly invited Editor opens project after sharing is disabled | HTTP 200 | HTTP 200 |

Existing collaborator-access limitation: users who joined through an old edit
link before this release retain their existing Viewer access until the Owner
removes them under Share. Disabling sharing revokes link-based access; it does
not remove an existing collaborator. Explicitly invited Editors retain access.

Sources: [December 23 baseline verification](https://github.com/AcadSecy/iitmandi-latex-deploy/issues/17#issuecomment-7974167528)
and [post-release comparison and existing-access limitation](https://github.com/AcadSecy/iitmandi-latex-deploy/issues/17#issuecomment-7988117575).
These are maintainer reports; no new screenshots or recordings are added.

## December 25, 2026 — every request, on build `da59481a0e`

Run after two changes to this code: the owner can get a new link (#414), and
old edit links give view access only (#469). On a throwaway copy of the portal,
with ordinary test accounts and Hindi and English text. The scripts are in
[`fixtures/browser-checks`](fixtures/browser-checks/README.md): `view-link.mjs`
(33 of 33), `share.mjs` (11 of 11). `write-requests.mjs` has the list of requests.

| Case | View link | Old edit link |
| --- | --- | --- |
| Logged out: link, project page, ZIP, live connection | Sign-in page, connection refused | the same |
| Another person, without the link | 403 | 403 |
| Joins by the link | Opens, read-only | Opens, read-only |
| 49 requests that change the project or show who is in it | 49 refused | 49 refused |
| Live connection: typing, deleting, suggesting, typing hidden behind a comment, moving somebody's comment, typing in a file that was not opened | 6 refused | 6 refused |
| Project before and after all of that: text, comments, files, settings, people, invitations, labels, chat | the same | the same |
| Copy | A project of their own, without the people of the first one | the same |
| Invited editor opens the link | Can still write | Can still write |
| Sharing off: page, link, ZIP | 403, 404, 403; the invited editor stays | the same |
| Sharing on again | View access | View access |
| Invited viewer opens it | | Stays viewer |
| "Get a new link" | Old link 404, the open editor says so and closes, new link works, invited person can still write | |

- The requests are for files and folders, upload, settings, name, sharing, roles,
  invitations, access requests, ownership, comments, chat, labels, restores, the
  history, templates, deletion and the administrators' pages. 46 were answered
  403, one was sent to the "restricted" page, two addresses do not exist (404).
- Somebody who is still listed in a project from an edit link of the time before
  #469 was made up in the database: the same requests and live changes are
  refused, and the access ends when sharing is turned off.
- Changing an invited editor to viewer takes writing away, over the live
  connection too. Taking back an invitation and removing a person work.
- A viewer may still download the ZIP, make a copy and start a comment.

## Proof and provenance

`E17` denotes the private evidence root outside Git. `E17/index.csv` contains the
current manual rows; the historical SL-21 INCONCLUSIVE observation is preserved in
`E17/test-results/SL-21-history-before-2026-12-09.json`. Original captures remain
private under `E17/screenshots/` and `E17/recordings/`; source test logs/JSON remain
under `E17/runtime/node24-unit/results/`. Sanitized derivatives and source/output
hash mappings live under `E17/sanitized/pr-candidate/`. Only these four user-approved
visual derivatives were previously published:

- [SL-07 sanitized visual](https://github.com/user-attachments/assets/44c3fee2-539a-46e6-addb-ce0b24b3d03d)
- [SL-16 sanitized visual](https://github.com/user-attachments/assets/71fab62c-fe6d-4e39-87c6-4bca76c6eb84)
- [SL-12 sanitized visual](https://github.com/user-attachments/assets/7b2355b0-4837-4024-9684-6c51de5ef924)
- [SL-13 sanitized visual](https://github.com/user-attachments/assets/ee194b62-f0a3-4ad1-b202-958204bb1194)

## Consolidated limitations

- Most manual observations are tester-reported without captures; SL-21 has none.
  SL-12's screenshot shows disabled document/compiler/TeX Live controls, not proof
  every setting is disabled. Actor labels derive from tester context. SL-02's
  previously reviewed screenshot has no retained file reference; none is invented.
- UI restrictions and mocked unit assertions do not prove the complete HTTP/socket
  authorization-to-persisted-document chain. Viewer-specific HTTP project-operation
  enforcement and full live revocation integration remain unavailable coverage.
- Legacy token units directly test read-only grants with editing disabled; real-time
  units reject ordinary Viewer edits. Downstream pipeline tests validate processing,
  not the permission boundary; no explicit denied-update `queueChange` assertion
  or persisted-document integrity guarantee is established by the selected tests.
- SL-23 and SL-24 are tester-reported passes with no newly approved saved captures.
  SL-24 has no independent exact role-label or direct backend check. No deployed
  process-environment inspection or exact deployed revision is claimed.
- Viewer copy/source-download policy remains unconfirmed. SL-18 does not establish
  token rotation or membership restoration. Reviewer comment/tracked-change scope
  depends on product policy/features.
- Reusable-link SL-25–SL-27 cases were excluded because the observed UI exposed only
  legacy sharing. No reusable-link backend conclusion is drawn.
- Historical automated failures remain disclosed; the isolated mock diagnostic is
  separate from historical totals and is not a deployed-security or CI-pass claim.
- No raw media, logs, JSON, credentials or further evidence was published here.
  Sanitized SL-07 supports updates/reload; readonly enforcement remains reported.
  SL-16 shows revoked message/dashboard, not the later normal-URL reopening attempt.

The unique `doc/testing/share-links-17.md` path avoids the competing Issue #16 file.
PR #72's maintainer should move its own record to `doc/testing/collaboration-16.md`;
its worktree and TC-01–TC-30 material were not changed here. All manual cases now
pass within their recorded scope; maintainer disposition of remaining limits and
review of the local documentation update are still required before publication.
