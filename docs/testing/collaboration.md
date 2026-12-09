# Collaboration testing

## Issue #17 — Legacy share-link permissions

### Scope and acceptance boundary

Objective: share links must remain view-only when `SHARE_LINKS_CAN_EDIT=false`.
This report consolidates tester-reported manual observations and existing offline
unit runs; it is not an all-pass acceptance declaration or deployed security certification.
Documentation audit: 2026-12-04 (Asia/Kolkata). No additional tests were run during consolidation.

- Repository: `AcadSecy/iitmandi-latex-deploy`; branch `c/share-link-permissions-17`.
- Tested source: `ef2bb8a2640fd293fc07c4828300d623b3c70519`.
- Manual deployment: authorized institute HTTPS test environment; private project/link identifiers omitted.
- Deployed revision and effective `SHARE_LINKS_CAN_EDIT`: **NOT VERIFIED**.
  The checkout SHA and observed Viewer-only UI do not prove either deployment value.
- Manual browser versions, run times, document OT type and effective login overrides: **UNKNOWN**.
- Legacy project-token sharing, reusable invitation links, explicit email invitations
  and existing collaborator privileges are distinct mechanisms.
- Active manual matrix: **SL-01–SL-24 only**. The observed Share dialog exposed
  legacy links; SL-25–SL-27 were excluded because the newer reusable-link UI was
  unavailable. No conclusion follows about its backend availability or authorization.

### Manual actors, fixtures and method

| Label | Actor/session |
| --- | --- |
| A | Project owner |
| B | Unrelated authenticated user; becomes link-only Viewer after joining |
| C | Explicitly invited collaborator, reused sequentially as Editor, Viewer or Reviewer |
| D | Historical optional plan label; no fourth account confirmed; map relevant subcases to C |
| L | Logged-out independent browser session, not another account |

Three authenticated accounts were available. Tester reported independent sessions
for the relevant live-update/downgrade checks. Ordinary tabs are not independent;
future repetitions should verify distinct profile identities privately. Never export login state.

Disposable fixture name: `Share Link Permissions Test`; P-L denotes the legacy
fixture. P-R was reserved for excluded reusable-link coverage and is not evidence
of an executed fixture. Use harmless `main.tex`, `notes.txt`, `scratch/` and marker
`SL-BASELINE-001`. A establishes compilation, source/tree persistence and initial
sharing state before B joins. Use a separate never-joined fixture for SL-17.
Do not infer a nonmember state from cleared cookies.

### Active manual scenario matrix

Statuses below reflect the historical evidence index plus the tester-reported
SL-21 update on December 9, 2026; they are not inferred from unit results.
**22 PASS, 0 INCONCLUSIVE, 2 BLOCKED**. PASS is limited to the recorded UI
or tester-reported scope; hidden controls do not establish backend write denial.
Copy/download PASS observations retain unresolved product-policy qualifications.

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
| SL-23 | BLOCKED | role-change HTTP403; pending-invite UI failure; removal unverified |
| SL-24 | BLOCKED | no authorized genuine historical edit-token fixture |

SL-21 is **PASS — Manual UI verification (tester-reported)**. On December 9,
2026, the Owner explicitly invited a collaborator as Viewer. The Viewer opened
through the invitation, could read the document and received Owner updates in
real time, but could not directly edit, create files, rename/delete existing files
or modify project settings through the normal UI. No screenshots or recordings
were captured, and no independent direct HTTP mutation test was performed;
server-side authorization was not independently verified. The earlier Reviewer
subcase is preserved: C could not directly edit and retained Reviewer functionality
without gaining Editor permissions after opening the legacy Viewer share link.
SL-22 remains an earlier tester-reported PASS; subsequent role-management errors
are separate observations and do not retroactively replace it. SL-24 remains
BLOCKED without a genuine authorized historical fixture; no constructed or
enumerated tokens were used. SL-18 does not establish token rotation or membership restoration.

### Manual evidence inventory and audit

Artifact namespace `E17` means the private external package
`/home/ayush-pandey/issue17-evidence`, outside Git. Paths here are artifact
identifiers, not repository-relative download links. The index contains the historical
manual execution record and the December 9 SL-21 update; the current external
index and READMEs are synchronized, with the previous SL-21 record preserved separately.

| Artifact identifier | Referenced case | Audit |
| --- | --- | --- |
| `E17/recordings/SL-07-AB-realtime-view.webm` | SL-07 | Exists; 1,070,942 bytes; not opened during this audit |
| `E17/screenshots/SL-12-B-settings-restricted.png` | SL-12 | Exists; 113,553 bytes; not opened during this audit |
| `E17/screenshots/SL-13-B-sharing-restricted.png` | SL-13 | Exists; 77,439 bytes; not opened during this audit |
| `E17/recordings/SL-16-AB-sharing-disabled.webm` | SL-16 | Exists; 761,162 bytes; not opened during this audit |

The table above inventories private original captures, not published derivatives.
Those original files remain private. Separately sanitized versions were reviewed,
approved by the user and uploaded to Draft PR #203:

- [SL-07 sanitized visual](https://github.com/user-attachments/assets/44c3fee2-539a-46e6-addb-ce0b24b3d03d)
- [SL-16 sanitized visual](https://github.com/user-attachments/assets/71fab62c-fe6d-4e39-87c6-4bca76c6eb84)
- [SL-12 sanitized visual](https://github.com/user-attachments/assets/7b2355b0-4837-4024-9684-6c51de5ef924)
- [SL-13 sanitized visual](https://github.com/user-attachments/assets/ee194b62-f0a3-4ad1-b202-958204bb1194)

The candidate manifest maps original hashes to sanitized output hashes. Only those
four visual derivatives were published; raw logs, JSON results and all other
candidates remain unpublished. No complete screenshot coverage is claimed.
SL-21's December 9 update is tester-reported with no new capture and no independent
direct HTTP authorization test. The evidence index now records PASS; its previous
INCONCLUSIVE record is retained in `E17/test-results/SL-21-history-before-2026-12-09.json`.
No sanitized SL-23 HTTP capture is recorded. SL-02's previously reviewed screenshot
has no retained file reference; none is invented. Token-bearing originals must not
be published. No media was modified or newly uploaded during this synchronization.

README still contains setup-time NOT RUN/empty-directory/UNKNOWN statements;
later sections explain historical scope but do not fully update those statements.
This is a documentation consistency limitation, not grounds to change recorded
results. Recommend a separate evidence-README reconciliation; neither it nor
`index.csv` was modified here.

### Offline automated methodology

Runtime namespace `RT17` means `E17/runtime/node24-unit`; a run ID below denotes
`RT17/results/<run-id>/`. All recorded runs used the same source SHA above.
Counts were recomputed from each JSON file's individual assertion statuses and
checked against its top-level totals. Each requested file has nonzero assertions.
The seven final JSON runs cover 18 distinct suite files with no double-counted reruns.

- Node `v24.18.1`, Yarn `4.18.0`, Vitest `4.1.5`, Git `2.39.5`.
- Image: `sha256:a3b6b9621c43fee757dac5a9a704408bddaf072cc0def013c5f7a4999931312b`.
- Isolated image additionally provides Python `3.11.2`, make `4.3`, g++ `12.2.0`.
- Source snapshot exported from the source revision; 6,459 exported files checked
  against Git and unchanged after runs. Lockfile SHA-256:
  `e3e281903be7cc03d0eaae94dbab917ad369f183cb2973c11826372e2eadef5a`.
- Execution: `--network none`, nonroot UID/GID, `--cap-drop ALL`,
  `--security-opt no-new-privileges`, read-only container root/runtime/source and
  dependencies; dedicated writable diagnostics/temp/Vite caches. No privileged
  mode, host networking, Docker socket, database mounts or institute credentials.
- `NODE_ENV=test`, `REQ_VALIDATION_MODE=enforce`,
  `OVERLEAF_CONFIG=/work/empty-settings.cjs` containing `module.exports = {}`.
  The real settings loader merges defaults; individual suites can replace settings
  with their own mocks. An empty external override does not override a suite's mock.
- No MongoDB, Redis or application service was started. Service/model dependencies
  were inspected and mocked before dynamic subject import. Network-disabled execution
  succeeded without external services; it is not a real database integration test.
- Preparation, separately network-enabled, used immutable focus initially for
  `@overleaf/web`, later for `@overleaf/web @overleaf/real-time`. It did not alter
  package versions or the lockfile. Outer `YARN_ENABLE_SCRIPTS=false` and telemetry
  restrictions remained; the Git package's nested Yarn Classic native build required
  the isolated native-tool image. Attempts to suppress that nested build failed and
  remain recorded. Preparation was not repeated for later test groups.

### Automated results and exact selections

Paths below are relative to the repository root. E/P/F/S = executed/passed/failed/skipped.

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

| Group | E/P/F/S | Exit | Run ID |
| --- | --- | ---: | --- |
| Core (manager + middleware + levels) | 212/212/0/0 | 0 | Two core runs listed below |
| Legacy token access | 105/105/0/0 | 0 | `legacy-token-access-20261204T085611Z` |
| Real-time authorization | 172/172/0/0 | 0 | `realtime-authorization-20261204T090248Z` |
| Document-update pipeline | 33/33/0/0 | 0 | `document-update-pipeline-20261204T090711Z` |
| Collaborator/invitation | 302/301/1/0 | 1 | `collaborator-invitations-20261204T091110Z` |
| Project operations | 309/179/130/0 | 1 | `project-operations-20261204T093305Z` |

The 114 unhandled errors in the final run are additional error diagnostics, not
114 additional failed tests. There is no JSON/count discrepancy with the stated totals.

The following are the exact inner test commands extracted from the saved Docker
invocations. In each, `yarn_cli=/work/tooling/node_modules/@yarnpkg/cli-dist/bin/yarn.js`.
Original complete Docker commands (including mounts, clean environment and version
checks) are retained under the identified private artifacts; no broad directory
selection or acceptance tests were run.

**Authorization manager** — cwd `/work/src/services/web`; artifact `RT17/results/native-tools-20261204T084814Z/test-launch-retry-command.txt`.

```bash
node "$yarn_cli" exec vitest run --project=Parallel test/unit/src/Authorization/AuthorizationManager.test.mjs --reporter=default --reporter=json --outputFile=/diagnostics/test-results.json --passWithNoTests=false --maxWorkers=1 --no-file-parallelism
```

**Core authorization** — cwd `/work/src/services/web`; artifact `RT17/results/core-authorization-20261204T085351Z/command.txt`.

```bash
node "$yarn_cli" exec vitest run --project=Parallel test/unit/src/Authorization/PrivilegeLevels.test.mjs test/unit/src/Authorization/AuthorizationMiddleware.test.mjs --reporter=default --reporter=json --outputFile=/diagnostics/test-results.json --passWithNoTests=false --maxWorkers=1 --no-file-parallelism
```

**Legacy token access** — cwd `/work/src/services/web`; artifact `RT17/results/legacy-token-access-20261204T085611Z/command.txt`.

```bash
node "$yarn_cli" exec vitest run --project=Parallel test/unit/src/TokenAccess/TokenAccessController.test.mjs test/unit/src/TokenAccess/TokenAccessHandler.test.mjs --reporter=default --reporter=json --outputFile=/diagnostics/test-results.json --passWithNoTests=false --maxWorkers=1 --no-file-parallelism
```

**Real-time authorization** — cwd `/work/src/services/real-time`; artifact `RT17/results/realtime-authorization-20261204T090248Z/test-relaunch-command.txt`.

```bash
node "$yarn_cli" exec vitest run --config vitest.config.unit.cjs test/unit/js/AuthorizationManager.test.js test/unit/js/WebsocketController.test.js test/unit/js/WebsocketLoadBalancer.test.js --reporter=default --reporter=json --outputFile=/diagnostics/test-results.json --passWithNoTests=false --maxWorkers=1 --no-file-parallelism
```

**Document-update pipeline** — cwd `/work/src/services/real-time`; artifact `RT17/results/document-update-pipeline-20261204T090711Z/command.txt`.

```bash
node "$yarn_cli" exec vitest run --config vitest.config.unit.cjs test/unit/js/DocumentUpdaterController.test.js test/unit/js/DocumentUpdaterManager.test.js --reporter=default --reporter=json --outputFile=/diagnostics/test-results.json --passWithNoTests=false --maxWorkers=1 --no-file-parallelism
```

**Collaborator/invitation** — cwd `/work/src/services/web`; artifact `RT17/results/collaborator-invitations-20261204T091110Z/command.txt`.

```bash
node "$yarn_cli" exec vitest run --project=Parallel test/unit/src/Collaborators/CollaboratorsController.test.mjs test/unit/src/Collaborators/CollaboratorsInviteController.test.mjs test/unit/src/Collaborators/CollaboratorsInviteHandler.test.mjs test/unit/src/Subscription/LimitationsManager.test.mjs --reporter=default --reporter=json --outputFile=/diagnostics/test-results.json --passWithNoTests=false --maxWorkers=1 --no-file-parallelism
```

**Project operations** — cwd `/work/src/services/web`; artifact `RT17/results/project-operations-20261204T093305Z/command.txt`.

```bash
node "$yarn_cli" exec vitest run --project=Parallel test/unit/src/Editor/EditorHttpController.test.mjs test/unit/src/Project/ProjectController.test.mjs test/unit/src/Downloads/ProjectDownloadsController.test.mjs test/unit/src/Uploads/ProjectUploadController.test.mjs --reporter=default --reporter=json --outputFile=/diagnostics/test-results.json --passWithNoTests=false --maxWorkers=1 --no-file-parallelism
```

For all seven run directories, `test-results.json` is the count/assertion source.
Ordinary runs use `test.log` and `exit-code.txt`. Exceptions:

- `native-tools-20261204T084814Z`: use `test-launch-retry.log`,
  `test-launch-retry-exit-code.txt`, and `final-report.json` for the successful run.
- `realtime-authorization-20261204T090248Z`: use `test-relaunch.log`,
  `test-relaunch-exit-code.txt`, and `final-report.json` for the successful run.

Their first launches exited 125 before Node/tests started: PnP preparation removed
an empty generated cache mountpoint. Only that external generated directory was
restored, then the same suite selection ran. Original logs remain; do not use an
initial launcher failure as the final suite exit. Initial build-reference and Git/
native-package preparation failures are retained separately, not counted as tests.

### Failure analysis and infrastructure limits

**Invitation fixture (1 failure).**
`CollaboratorsInviteController.test.mjs:133,240-242` replaces `@overleaf/settings`
with `ctx.settings={}`. At `:963`, the logged-out `viewInvite` assertion expects
`/register`; actual output is `/login`. `Features.mjs:54-55` tests
`Boolean(Settings.enableRegistrationPage)`; the property is **undefined**, so
its Boolean value is false. `CollaboratorsInviteController.mjs:390-394` therefore
chooses `/login`. This is a fixture/expectation mismatch in this invocation, not
a confirmed application-security defect or the deployed SL-23 root cause.

The normal registration module (`services/web/modules/registration-page/index.mjs:6-16`)
reads `OVERLEAF_ENABLE_REGISTRATION_PAGE`, otherwise enables registration when
LDAP/SAML/OIDC are disabled, and then sets `Settings.enableRegistrationPage=true`.
The isolated unit fixture does not run that initialization. A global settings file
cannot supply the property to the replacement mock. The later read-only investigation
(`invite-config-analysis-20261204T093048Z`) performed no corrective rerun. The
original failed result remains; no mocked response/assertion was forced.

**ProjectController (161 executed: 31 passed, 130 failed).** Sixteen failures
report the missing `EditorController.promises.setImageName` mock directly; 114
failures are timeouts. The 114 unhandled `next is not a function` diagnostic
attributions overlap with the timeout cohort: their latest-test leaf-title
multiset matches the timeout-test titles, including repeated parameterized titles.
They are not 114 additional failed tests, and this attribution does not establish
a unique one-to-one causal trace for every parameterized case.

This is an unchanged-staging source/test baseline result at `ef2bb8a2640fd293fc07c4828300d623b3c70519`
in the recorded isolated invocation. Source, test, bootstrap, Vitest configuration
and lockfile bytes matched that commit and the exported snapshot. No evidence
attributes these failures to Issue #17 application changes. This is not a claim
that all failures reproduce identically in CI or are caused by Docker.

Source `ProjectController.mjs:811` calls `setImageName` when project imageName is
absent. The shared test mock (`ProjectController.test.mjs:117+`) lacks the method;
the loadEditor fixture (`:962+`) lacks imageName. A stub assigned in the separate
settings test (`:612`) is not shared setup. The controller's catch (`:1207`) calls
`next(err)`, while many tests call `loadEditor(req,res)` without next and wait for a
render callback. This supports a per-test missing-mock/error/timeout cascade;
it does not prove that one failed test corrupted all subsequent cases or independently
establish every failure's cause. The original run completed naturally after 582.67
seconds and was not killed. Treat it as failed, including its unhandled errors.

No successful diagnostic rerun was completed. A later intended single-test
reproduction attempt was aborted after a test-filter construction error left the
filter on a separate shell line. It produced no completed test results and does
not affect the totals: **1,133 executed, 1,002 passed, 131 failed, 0 skipped**.
The external artifact `RT17/results/projectcontroller-diagnosis-20261204T095202Z/`
contains `diagnostic-report.md`, `failure-breakdown.json`, the attempted command
and interrupted output. No application/test fixture was edited or response forced.

Warnings elsewhere include Node's `punycode` deprecation; dependency preparation
also reported peer/package-extension warnings, experimental PnP ESM support and
intentionally disabled outer build scripts. Full logs retain diagnostics. Generic
unit failures do not establish a deployed authorization defect.

### Verified assertions versus missing coverage

| Property | Evidence and limit |
| --- | --- |
| Tested legacy grant path is Viewer-only when editing disabled | TokenAccessController sets mocked `shareLinksCanEdit=false` and asserts read/write-link grant delegates READ_ONLY membership plus read-only audit data. No real database or effective deployment flag is verified. |
| Ordinary Viewer edit rejected in backend units | Real-time AuthorizationManager denies readOnly editing; WebsocketController returns authorization error for ordinary edit under view-allowed/edit-denied mocks. No frontend is involved. |
| Reviewer/Editor/Owner distinctions | Sampled real-time permission/operation routing assertions; not a complete integrated role matrix. |
| Rejected Viewer edit never queued | **Missing explicit `queueChange.notCalled` assertion** on unauthorized update path. Payload-corruption/size queue rejection tests are not user-authorization tests. |
| Link acceptance through persisted write denial | **No integration test** covers the complete chain or unchanged stored document after a rejected Viewer write. |
| Live revocation | Manual SL-16/SL-22 reports and unit event predicates/disconnect calls exist, but no complete automated integration of owner toggle, session invalidation, races and subsequent writes. |
| Historical edit token | No genuine authorized fixture; synthetic grant-path coverage does not close SL-24. |
| Project operations | Controller delegation/validation is exercised; Viewer-specific HTTP middleware for create file/folder, rename/delete, upload, ZIP, copy and settings was not directly run. No persisted-state guarantee. |
| Named Editor independent of link | Tester-reported SL-20 supports the UI workflow; current selected mocked units do not prove the deployed lifecycle. |
| Reusable invitation links | Outside active manual scope; no general authorization conclusion from UI absence. |

### SL-23 — unresolved collaborator-management blocker

Owner A reported role-change and pending-invitation revocation failures through the
normal UI. Firefox Network inspection confirmed **HTTP 403 on the actual role-change
PUT**; UI displayed "Something went wrong" and restarting the browser did not help.
Invitation revocation's precise HTTP response was not independently established.
Accepted-member removal and successful access revocation remain unverified.

On December 9, 2026, the Owner reproduced the collaborator role-change failure on
`latex.iitmandi.ac.in`: the actual PUT returned **403 Forbidden**, with response
`Server: Apache`, content type `text/html`, and an HTML Forbidden page containing
"You don't have permission to access this resource." These tester-reported
observations support an upstream Apache proxy/security-configuration rejection
hypothesis, but do not establish the rejection stage or a confirmed proxy bug.
No raw request headers, credentials or private project identifiers are reproduced.

The maintainer requested comparison against `http://172.19.17.79:8080`.
That comparison has **not been completed**: the laptop's Docker network
`issue20-postfix-review_default` owns `172.19.0.0/16` through bridge
`br-66485de9b14e`. The destination `172.19.17.79` falls within that subnet,
and Linux selects the local Docker bridge route. Browser and curl connections
failed; no successful direct-server connection has been established. This confirms
a local routing overlap, not that the institute server is down or its network
blocks access. No networking changes were made during the read-only investigation.
SL-23 remains **BLOCKED**, pending the authorized direct-server comparison and
maintainer investigation. SL-24 remains BLOCKED for lack of an authorized genuine
historical edit-token fixture.

Relevant source routes are PUT/DELETE `/project/:Project_id/users/:user_id` and
DELETE `/project/:Project_id/invite/:invite_id` in `CollaboratorsRouter.mjs`.
They include login/project-admin middleware, but the selected controller tests call
handlers directly. They do not exercise deployed CSRF/origin checks, proxy rules,
sessions or complete HTTP validation. Do not conflate any separate editing-session
endpoint with these routes. A unit-tested capacity-denied forbidden branch is not
proof of this deployment's rejection reason.

Root cause **UNKNOWN**; no security vulnerability confirmed. CSRF, origin filtering,
project-admin rejection or upstream restrictions remain hypotheses only. Request
private maintainer-side correlation of sanitized status/error/rejection-stage and
deployed revision/configuration for each failing operation independently. Never
publish raw headers, cookies, CSRF/share tokens or private URLs. Unit successes do
not resolve SL-23, and the earlier SL-22 PASS is retained separately.

### Reproduction and evidence review

1. Obtain a separately authorized disposable-project/test run. Privately establish
   deployment revision, effective `SHARE_LINKS_CAN_EDIT`, login policy, browser
   versions, account roles, fixture/OT type and run times; leave unknowns explicit.
2. Establish A's harmless baseline and independent A/B/C/L sessions. Repeat only the
   required active SL IDs with their initial membership state and expected policy.
   Keep Reviewer/Viewer subcases separate; do not reuse an already-joined fixture
   for the never-joined check. Do not construct historical tokens or force absent UI.
3. Inspect the source revision and worktree status. Use a verified exported snapshot
   and the recorded image/toolchain; do not point tests at institute/shared services.
   If dependencies are unavailable, preparation needs explicit authorization; retain
   immutable lockfile and controlled outer scripts. Do not automatically reinstall.
4. Use the exact selected-file command and matching service cwd above. Reproduce
   the saved Docker isolation: network none, readonly source/dependencies,
   unprivileged nonroot process and dedicated writable cache/output/temp directories.
   Mount no credentials, service data or Docker socket. Preserve generated cache
   mountpoints after any PnP focus. Do not broaden selectors or silently fix fixtures.
5. Store each run separately outside Git. Read JSON assertion counts and filenames,
   exit code, startup/unhandled errors and actual failure messages. A zero exit
   without tests is not a pass. Keep original failures and distinguish any later rerun.
6. Record UI observations separately from backend/unit/integration conclusions.
   Review and sanitize media before publication; do not export raw HAR/session data.
   Restore fixtures and memberships only through authorized ordinary owner workflows;
   keep blocked restoration visible rather than treating it as successful.

These are reproduction instructions, not permission to run further tests or access
a deployment. No tests were executed during this documentation audit.

### Issue #16 / PR #72 integration and final conclusion

At this Issue #17 base, `docs/testing/collaboration.md` does not exist. The local
Issue #16 worktree (`c/collaboration-review-tests`,
`ec17e19cd1556b70eccaca7476decf9e2a0c1ae7`) independently adds a 1,068-line document
at the same path covering TC-01–TC-30. Remote PR status was not queried. No Issue #16
results, media-review claims or unrelated code changes were copied into this draft.

PR #72 independently introduces the same documentation path. This Draft PR may
be opened before PR #72 merges, but the independently added files may have an
**add/add conflict**. Preferred integration order:

1. Merge PR #72 first.
2. Reconcile Issue #17 onto updated staging.
3. Preserve Issue #16's TC-01–TC-30 procedures, results and evidence qualifications.
4. Integrate Issue #17 material into the existing document under its own section,
   keeping SL numbering, actors, environments and results distinct.

Do not resolve the conflict by choosing one entire file, duplicating the TC
checklist or copying unrelated Issue #16 changes. PR #72 and its worktree were
not modified. Coordinate this reconciliation with maintainers before final review.

Observed UI restrictions and targeted backend units support the view-only objective
for their recorded scope. **Overall acceptance remains incomplete:** 131 automated
failures, two manual blockers, unknown effective
deployment configuration and missing authorization-to-persistence integration.
Resolve or explicitly disposition fixture failures; complete missing policy/coverage
and private SL-23 investigation before describing a final PR as fully verified.
Only this documentation draft is changed; no application/test/manifest/lockfile,
evidence file, commit, push or PR operation is part of this consolidation.
