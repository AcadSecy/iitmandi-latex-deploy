# Issue #16: collaboration and review testing record

## Scope and acceptance

Manual UI testing for [Issue #16](https://github.com/AcadSecy/iitmandi-latex-deploy/issues/16): comments, Track Changes, Reviewer permissions and simultaneous collaboration. **30/30 tester-reported PASS**; no manual FAIL or BLOCKED and no bug issue links were supplied. The case table records the actual executed variants and repeatable procedures, rather than treating every originally proposed expanded step as executed. Expected behavior was met in the reported scope of each row.

The [maintainer review](https://github.com/AcadSecy/iitmandi-latex-deploy/pull/72#pullrequestreview-6273828649) accepts these rows as manual UI checks, accepts the sanitized ZIP as proof, and sets the controller-test validation mode to `enforce-log`. The [follow-up](https://github.com/AcadSecy/iitmandi-latex-deploy/pull/72#issuecomment-7588967819) confirms no further backend authorization or deployment testing is required from the contributor for #16. PR #72 remains draft; this preparation does not close the issue or mark the PR ready. Consolidated coverage limits are below.

## Environment and reproduction setup

| Field | Recorded value / provenance |
| --- | --- |
| Environment | Tester-reported authorized institute test server. [Server documentation](../../deploy/server/README.md) describes an amd64 Docker Compose deployment; historical effective configuration was not independently verified. |
| Sessions and roles | Three independent authenticated browser sessions: A Owner, B Editor, C initially Editor; C Reviewer in TC-17–TC-24 and TC-30, Editor in TC-25–TC-29. Separate profiles/browsers, not tabs sharing one login. |
| Browser names/versions and client OS | UNKNOWN for all three sessions; requires contemporaneous sanitized browser/OS records or tester confirmation tied to the run. |
| Manual run ID, tester/date/timezone, network conditions | UNKNOWN; requires a contemporaneous run record. File timestamps and PR dates do not establish execution time. |
| Deployed SHA, revision discovery method/time | UNKNOWN; requires a deployment/image record correlated with the manual interval, including rollbacks. Do not substitute the checkout or CI SHA. |
| Checklist original staging base | `1ff3043ca34eaa2c24767fe8c42658acfdc25d09`; branch `c/collaboration-review-tests`. |
| Document-operation type | UNKNOWN for the tested document. Source uses OT: [frontend selection](../../services/web/frontend/js/features/source-editor/extensions/realtime.ts) chooses history-OT or legacy ShareJS; [UpdateManager](../../services/document-updater/app/js/UpdateManager.js) and [HistoryOTUpdateManager](../../services/document-updater/app/js/HistoryOTUpdateManager.js) implement the paths. |
| Historical deployed validation mode | UNKNOWN; checked-in image defaults do not prove the historical effective setting. |
| Track Changes availability | VERIFIED (manual UI): available and functional. Backend entitlement and authorization enforcement were not independently verified. |
| Local unit-test tools | Node 24.22.1, Corepack 0.36.0, Yarn 4.18.0; focused immutable PnP installation, no manifest/lockfile/configuration changes. |

1. Use only an authorized, disposable project (`Issue16-<run-id>-<case-or-group>`). A creates `main.tex`, selects pdfLaTeX, privately invites B/C as Editors, and opens the same document in all three sessions. Do not store invitation links or credentials in evidence.
2. Seed the baseline below and compile before testing. Begin with tracking off and no comments/suggestions; enable Reviewing for the relevant cases. If a required precondition fails on a future repeat, record BLOCKED rather than changing the historical results.
3. Reuse the thread for TC-01–TC-05 and the two suggestions for TC-10–TC-15. Use fresh copies or seed separate comments/suggestions through normal UI actions for other cases. For a repeat of TC-10–TC-15, seed `This sentence will be modified during review.`; for TC-16/TC-21, use a paragraph containing `multiple`. These are reproduction fixtures, not recovered historical source. TC-25's recorded tracked state differs from the original tracking-off fixture.
4. Before concurrency checks, wait for synchronization and use a countdown. Compare involved sessions, refresh and compile where specified; near-simultaneous clicks do not establish a server operation order. Capture two browsers side by side where feasible and retain C independently.
5. Record versions via browser About pages before future runs. Recover deployed SHA only from authorized revision displays/build records. For OT type, use the test document's already-received declared join metadata (`history-ot` or `sharejs-text-ot`); payload shapes alone are inconclusive. Keep UNKNOWN if unverifiable; do not migrate documents or change runtime state to discover the type.
6. Never use confidential projects, save raw HAR/session dumps, or change services, migrations, databases or Docker volumes for this checklist. Record actual/expected outcomes, revision/type/browser, sanitized evidence and real bug links for any future failure; preserve prior attempts.

```latex
\documentclass{article}
\begin{document}
\section*{Issue 16 disposable collaboration fixture}

COMMENT-ANCHOR alpha beta gamma.

INSERT-ANCHOR one two three.

DELETE-ANCHOR delta epsilon zeta.

REPLACE-ANCHOR red green white.

NEARBY-ANCHOR north south east west.

REVIEW-ANCHOR lambda mu nu.

PARALLEL-A apple.

PARALLEL-B banana.

PARALLEL-C cherry.

Final paragraph remains unchanged.
\end{document}
```

## Manual case table

All statuses below remain the tester's manual UI results. Independently inspected artifact coverage is identified in the evidence index and limitations, not inferred from a PASS or filename. No new manual tests were run for this revision.

| ID | Case / reproduction steps | Actual outcome (tester-reported) | Status |
| --- | --- | --- | --- |
| TC-01 | **Owner creates a comment.** A selects COMMENT-ANCHOR text, adds one anchored comment and leaves it unresolved. | A created an anchored comment. | PASS |
| TC-02 | **Collaborators see the comment.** Keep B/C connected to the TC-01 document; inspect the Review panel in both sessions. | B and C saw A’s comment. | PASS |
| TC-03 | **Collaborator replies.** B replies once to A’s TC-01 thread; inspect that thread in A/C. | B’s reply was visible to A and C. | PASS |
| TC-04 | **Comment resolution.** A resolves the thread with the checkmark; observe the active panel in A/B/C without refreshing. | The thread disappeared automatically from all three active Review panels. | PASS |
| TC-05 | **Comment persistence after refresh.** After TC-04, refresh A/B/C and inspect the active Review panels. | The resolved comment stayed absent from all three active panels. Active-comment state only; see limitations. | PASS |
| TC-06 | **Comments from multiple users.** A/B/C each create a separately anchored comment; compare authors in all views, then refresh all three. | All three comments appeared in every account with correct authors and persisted after refresh. | PASS |
| TC-07 | **Concurrent replies.** C creates a thread; coordinate A/B replying almost simultaneously; compare all sessions and refresh. | Both replies appeared exactly once in A/B/C, without duplicates or missing replies, and persisted after all three refreshed. | PASS |
| TC-08 | **Delete text containing a comment anchor.** B deletes anchored text; inspect A/C, click the retained comment, refresh all three and compile. | Deletion synchronized; the comment remained visible to all three and navigated to the original text location. After refresh, text stayed absent and the comment remained; compilation succeeded. | PASS |
| TC-09 | **Enable Track Changes.** A switches Editing to Reviewing while B/C remain connected in Editing. | A entered Reviewing independently; B/C remained Editing. A’s Reviewing mode also persisted in TC-15. | PASS |
| TC-10 | **Suggest insertion.** A in Reviewing inserts `fully` in the sentence used for TC-10–TC-15; inspect the Review panel in A/B/C. | The highlighted insertion appeared with correct authorship and was visible to B/C. | PASS |
| TC-11 | **Suggest deletion.** A suggests deleting `during` while leaving the `fully` insertion pending; compare all accounts. | The panel showed deletion styling; the insertion remained intact and both suggestions were visible across accounts. | PASS |
| TC-12 | **Suggestions visible across users.** Observe the two pending suggestions in B/C without refresh, then refresh A/B/C. | Both suggestions arrived without refresh and remained in all three accounts after refresh, with correct authorship. | PASS |
| TC-13 | **Accept a suggestion.** A accepts the `fully` insertion; compare text and both pending entries in A/B/C. | The insertion became normal text and its entry disappeared; the deletion stayed pending. B/C displayed the expected result. | PASS |
| TC-14 | **Reject a suggestion.** B (Editor) rejects A’s `during` deletion; compare A/C and retain the accepted insertion. | `during` remained, the deletion entry disappeared, and accepted `fully` remained. A/C displayed the expected result. | PASS |
| TC-15 | **Processed suggestions persist after refresh.** After TC-13/14, refresh A/B/C, inspect the final sentence and A’s mode, and compile. | `This sentence will be fully modified during review.` remained; neither processed suggestion returned. Compilation succeeded and A remained Reviewing. | PASS |
| TC-16 | **Mixed acceptance and rejection.** A suggests inserting `carefully` and deleting `multiple`; B suggests inserting `simultaneously`. Compare all views. A accepts `carefully` and rejects deleting `multiple`; B accepts `simultaneously`. Refresh and compile. | All three suggestions were independent and correctly attributed across A/B/C. All accounts showed the expected final text, processed entries disappeared, changes persisted and compilation succeeded. No exact final sentence was supplied. | PASS |
| TC-17 | **Assign Reviewer role.** A changes C from Editor to Reviewer while C is connected. | C’s permission change took effect without refresh. | PASS |
| TC-18 | **Reviewer opens document and review panel.** C opens the document and Review panel; inspect modes, then refresh. | Reviewing was available; Editing was visible but disabled. Restrictions persisted after refresh. | PASS |
| TC-19 | **Reviewer attempts direct editing.** C types while Reviewer; inspect the resulting change in A/B. | Typing became a suggestion rather than a direct edit; A/B saw it and Editing remained disabled. | PASS |
| TC-20 | **Reviewer comments and replies.** C creates a comment and replies to another thread; observe A/B without refresh. | A/B saw both changes without refresh and changes persisted; the persistence method and exact fixture wording were not specified. | PASS |
| TC-21 | **Reviewer suggests edits.** C suggests inserting `collaboratively` and deleting `multiple`; inspect A/B, then refresh. | Both suggestions had correct authorship, were visible to A/B and persisted after refresh. | PASS |
| TC-22 | **Reviewer accepts/rejects: UI permissions.** Create separate C- and A-authored suggestions. As C, withdraw its own via Reject change; inspect remaining processing controls. | C could withdraw its own suggestion, could not accept its own, and could not accept/reject A’s through the UI. Own withdrawal is permitted. Backend authorization was not independently tested. | PASS |
| TC-23 | **Reviewer role persists.** Reopen the project as C, inspect modes/suggestion controls, and confirm the role in A’s Share dialog. | C remained Reviewer, Reviewing active and Editing disabled; C could suggest but not process A’s suggestions. Share confirmed the role. Refresh coverage is also in TC-18. | PASS |
| TC-24 | **Active-session role changes.** A promotes C Reviewer→Editor, then demotes C back to Reviewer, without refresh. | Editing became available immediately and C could directly edit after promotion; Editing became disabled immediately after demotion. | PASS |
| TC-25 | **Three-account concurrent editing.** A Owner and B/C Editors actively type concurrently in the same document; compare synchronization, refresh and compile. | All three could type with minor lag; no missing/corrupted text was reported. Changes persisted and compilation succeeded. Intended recording shows one editor view with Reviewing/tracked entries; three-account participation is tester-confirmed. | PASS |
| TC-26 | **Comments with nearby edits.** A comments while B edits nearby and C observes; compare anchors and edits, refresh and compile. | The comment stayed correctly anchored, edits synchronized, changes persisted and compilation succeeded. | PASS |
| TC-27 | **Concurrent suggestions.** A observes; B/C are Editors in Reviewing and concurrently insert `and testing` at separate locations. Compare authors, refresh participant sessions and compile. | Both B/C-attributed suggestions appeared without duplication/loss, persisted after refresh and compilation succeeded. The actual-test recording shows one editor view. | PASS |
| TC-28 | **Two users accept one suggestion.** Show one pending insertion `TC28-CONCURRENT-ACCEPT` in A/B; coordinate both clicking Accept, inspect the result, refresh and compile. | Insertion appeared exactly once, its entry disappeared, the result persisted and compilation succeeded. | PASS |
| TC-29 | **Concurrent accept versus reject.** For pending `TC29-CONFLICT-TEST`, coordinate A Accept and B Reject; compare both accounts, refresh and compile. | Reject won this one attempt. A/B agreed on the final result after refresh and compilation succeeded; no general priority is established. | PASS |
| TC-30 | **Editor edits while Reviewer comments.** B is Editor, C Reviewer, A observes. Coordinate B editing and C commenting nearby; compare all views/restrictions, refresh and compile. | Edits synchronized across all three, the comment stayed correctly anchored, Reviewer UI restrictions persisted, both changes survived refresh and compilation succeeded. | PASS |

## Evidence index and provenance

[Sanitized evidence ZIP](https://github.com/user-attachments/files/35220021/issue16-evidence-sanitized.zip): **14 screenshots, six recordings and three verification documents** (`index.csv`, `verification.json`, `sanitization-report.md`). Paths below are archive-relative, not repository files or links to private local storage. Original media remain unchanged outside Git. Four original screenshot names began with a literal tab (`<TAB>`); only derivative filenames drop it, as mapped below and in the archive index with original/derivative SHA-256 hashes.

All screenshots were visually inspected; all six recordings decoded to the end. Action/result interpretation used sampled and selected full-resolution frames, not exhaustive human playback. Sanitization checks covered every exported video frame (**1,766**), plus all screenshots; independent visual review covered all screenshots and **116 sampled frames**. Neutral Account A/B/C replacements and covered TC-13/TC-14 hostname overlays are documented in the package. Every-frame automated coverage is not exhaustive human privacy certification. The maintainer accepted this package as proof; removal/restriction of the old attachment is with the repository owner and does not hold PR #72. Its revocation has not been confirmed.

| Case | Sanitized archive file(s) | Original-name difference / independently visible coverage |
| --- | --- | --- |
| TC-01 | `screenshots/TC-01-owner-comment.png` | Displayed anchored comment. |
| TC-02 | `screenshots/TC-02-third-user-sees-comment.png`; `screenshots/TC-02-editor-sees-comment.png` | Original: `screenshots/<TAB>TC-02-third-user-sees-comment.png`. B/C comment views. |
| TC-03 | `screenshots/TC-03-A-sees-B-reply.png`; `screenshots/TC-03-C-sees-B-reply.png`; `screenshots/TC-03-B-replies-to-A.png` | Original: `screenshots/<TAB>TC-03-A-sees-B-reply.png`. Original: `screenshots/<TAB>TC-03-C-sees-B-reply.png`. Reply views in A/B/C. |
| TC-04 | `recordings/TC-04-comment-resolution.webm` | Local resolution; cross-account synchronization is tester-reported. |
| TC-06 | `screenshots/TC-06-A-all-comments.png`; `screenshots/TC-06-B-all-comments.png`; `screenshots/TC-06-C-all-comments.png` | A/B/C comments and authors; refresh persistence is tester-reported. |
| TC-07 | `screenshots/TC-07-C-concurrent-replies.png` | C view of both replies; submission timing, A/B views and refresh are tester-reported. |
| TC-08 | `recordings/TC-08-comment-after-text-deletion.webm` | Retained comment after text deletion; later two-session side-by-side segment. |
| TC-10 | `screenshots/TC-10-A-suggested-insertion.png`; `screenshots/TC-10-B-sees-insertion.png` | Original: `screenshots/<TAB>TC-10-A-suggested-insertion.png`. A/B insertion state. |
| TC-11 | `screenshots/TC-11-A-suggested-deletion.png`; `screenshots/TC-11-B-sees-deletion.png` | A/B deletion state with prior insertion. |
| TC-13 | `recordings/TC-13-accept-suggestion.webm` | Visible insertion acceptance; sequential A/B views, not side by side. |
| TC-14 | `recordings/TC-14-reject-suggestion.webm` | Visible deletion rejection; sequential A/B views, not side by side. |
| TC-25 | `recordings/TC-25-three-account-concurrent-editing.webm` | One editor view; three active accounts are tester-confirmed, not independently shown. |
| TC-27 | `recordings/TC-27-concurrent-suggestions.webm` | Actual test, one view with B/C-attributed `and testing` suggestions; A observes. |

**Written observations only (no dedicated artifact located):** TC-05, TC-09, TC-12, TC-15–TC-24, TC-26 and TC-28–TC-30. TC-05 has **no screenshots or dedicated recording**. No placeholders or bug issue numbers are implied by these entries. Original local test reports/logs remain outside Git and are not public evidence links.

## Automated validation and accepted policy

The maintainer's accepted mode for these controller tests is **`REQ_VALIDATION_MODE=enforce-log`**, matching [`server-ce/Dockerfile`](../../server-ce/Dockerfile). [`parseReq.js`](../../libraries/validation-tools/parseReq.js) still falls back to cached `log` when unset/invalid, independently of `NODE_ENV`. Instrumented `logOnly`/fallback parsing can permit invalid primary-schema inputs in `log`; `enforce-log` rejects and logs, while plain `enforce` rejects without that instrumentation. No source, tests or validation settings were changed here.

| Run and provenance | Recorded result | Interpretation |
| --- | --- | --- |
| Original #16 focused local run, unchanged application source from staging base `1ff3043ca34eaa2c24767fe8c42658acfdc25d09` | **806 executed: 799 PASS / 7 FAIL** | Historical result preserved. The seven **fail under `log`, not applicable** under the accepted mode; maintainer does not classify them as defects. |
| Separate #16 CollaboratorsController diagnostic, invocation-only `REQ_VALIDATION_MODE=enforce` | **60 PASS / 0 FAIL** | Repeats existing tests; not additional unique coverage or a replacement for the original result. |
| [Issue #126 reported Web authorization/collaboration run](https://github.com/AcadSecy/iitmandi-latex-deploy/issues/126#issuecomment-7555398883), reported 9 December 2026, staging `f69f7283a014b9efc10eea4f638d37a6e9aef419`, `REQ_VALIDATION_MODE=enforce-log` | **415 PASS / 0 FAIL** | Existing #126 result adopted per maintainer decision; **not a new #16 execution**, not all 415 assertions claimed as controller-only. Does not establish live post-removal session behavior. |

The original seven CollaboratorsController assertions concern four malformed-project-ID rejection checks (`removeUserFromProject`, `removeSelfFromProject`, `getAllMembers`, `getAccessRequests`), two unexpected-field rejection checks (`setCollaboratorInfo`, `transferOwnership`), and `getShareTokens` expecting InvalidParamsError rather than BSONError. Their `log` results were fulfillment, a callback timeout, or later BSON conversion instead of strict rejection. Under the accepted policy these are recorded only as **fail under `log`, not applicable**. This is not an application-code fix or a new runtime rerun.

Original #16 suite breakdown, preserved for provenance:

| Suite | PASS | FAIL |
| --- | --- | --- |
| Web AuthorizationManager | 128 | 0 |
| Web authorization / collaborator roles / chat | 235 | 7 |
| Real-time authorization / sockets | 147 | 0 |
| Mocked document operations | 142 | 0 |
| Ranges tracker | 15 | 0 |
| Editor-core operations / rebase | 90 | 0 |
| Frontend comments / history / realtime | 42 | 0 |
| **Initial total** | **799** | **7** |

Exact historical commands, structured results and failure investigation remain in the original local test-results record, outside the repository. Source comparisons previously found matching controller/test/parser/lockfile blobs on staging `ef2bb8a2640fd293fc07c4828300d623b3c70519`; that was a static baseline comparison, not a runtime rerun of current staging.

For a future focused controller run using an already prepared repository toolchain, from `services/web`:

```bash
REQ_VALIDATION_MODE=enforce-log yarn vitest run --project=Parallel \
  test/unit/src/Collaborators/CollaboratorsController.test.mjs
```

Other relevant existing targets: `services/web/test/unit/src/{Authorization,Collaborators,Chat,DocumentUpdater}`, `Project/ProjectEditorHandler.test.mjs`; frontend Mocha `changes/comments.test.ts`, `history-ot.test.ts`, `realtime.test.ts` and review-panel `snapshot-ranges.test.ts`. Service/range packages are `@overleaf/document-updater`, `@overleaf/real-time`, `@overleaf/ranges-tracker` and `overleaf-editor-core`. This list is navigation for future runs, not a claim all broader suites executed. Some legacy scripts reference absent bin runners; consult the preserved exact commands before repeating them. No tests were rerun for this edit.

## CI and regression record

Verified successful CI for commit **`ec17e19cd1556b70eccaca7476decf9e2a0c1ae7`**: **Server image**, run **134**, **Build and check: PASS** ([run](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/44799426684), [job](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/44799426684/job/136507392421)). This applies only to that commit; the prepared edits and any future staging merge require their own CI result. Earlier successful jobs remain historical evidence: [run 118 on `d27d4295`](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/44373041809/job/135044717798), [117 on `ddb0d674`](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/44360242189/job/134999291342), [116 on `5c125751`](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/44165641056/job/134330812127).

[`pi-image.yml`](../../.github/workflows/pi-image.yml) builds the server image and performs login/project/compile/download/sandbox smoke checks; it does not replace multi-user acceptance. Its visibility/trigger conditions must be checked for each submission. The image runtime inherits `enforce-log` unless overridden; YAML does not establish that all controller tests ran. The separate [`CI` workflow](../../.github/workflows/ci.yml) runs selected units, not complete collaboration coverage. No workflow was manually dispatched for this revision.

Minimum regression record: standalone login not separately recorded; project opening covered by TC-18/23; compilation reported in TC-08, TC-15/16 and concurrent cases as specified; comments TC-01–08; Track Changes TC-09–16; Reviewer UI TC-17–24/30; simultaneous collaboration TC-25–30. Manual results, mocked unit assertions and image smoke checks are distinct coverage. Post-merge institute verification has not run; the maintainer requests no further contributor deployment testing for #16.

## Consolidated limitations

- **Scope of proof:** all 30 PASS outcomes are tester-reported UI checks accepted with qualifications. Stills do not prove submission timing or refresh persistence; sampled video views do not independently establish every account/action. TC-04 cross-account resolution is tester-reported; TC-06 lacks dedicated refresh proof; TC-07 has only C's screenshot. TC-08 has two sessions side by side, not a complete three-account sequence. TC-13/14 show sequential views. TC-25/27 show one view; TC-27 does not independently show the complete refresh/compile sequence. No additional TC-25 recording is required.
- **TC-05:** only resolved-comment absence from the active panel persisted. Resolved history access, message/reply preservation in history, reopening and anchor persistence were not verified; no screenshot or dedicated recording exists. TC-04 also did not verify B resolving, resolver metadata or reopening.
- **TC-22 / backend permissions:** C could withdraw its own suggestion but not accept it or process A's through the UI. Backend HTTP/socket authorization, forged/stale/in-flight operations and arbitrary role-assignment requests were not independently tested. This is a stated limit, not a security defect or remaining #16 closure prerequisite under the maintainer decision. Source-inspection candidates (broad read-access middleware on mutations, unmatched own-message deletion route, unused thread-ownership middleware and possible Reviewer comment-state mismatches) are not reproduced defects.
- **TC-29 / concurrency:** Reject won one manually coordinated attempt, not a priority rule. Only A/B convergence was reported; C comparison and deletion variant were not. TC-25 had minor lag and no separate same-position token-ordering check; its recorded Reviewing/tracked state differs from the original tracking-off plan. TC-28/29 do not establish deterministic ordering, safe duplicate server requests, all schedules, or backend concurrency correctness.
- **Unexecuted expanded variants:** TC-07 three senders; TC-08 undo/redo, detached-state labeling and cut/paste; TC-09 enabling B/C tracking; TC-12 switching/reopening documents; TC-13 accepting deletion; TC-14 rejecting insertion; TC-16 red-to-blue replacement/KEEP-DROP fixture; TC-19 deletion/cleanup; TC-21 processing follow-up; TC-23 sign-out/new-login; TC-26 C editing/undo; TC-27 overlapping/deletion/reject-all; TC-28 deletion acceptance; TC-30 subsequent reply. The table preserves executed variants, not claims that these additional steps passed. TC-15 checks processed outcomes; TC-12 checks pending persistence. TC-20's persistence method and TC-16's exact final sentence were not supplied.
- **Environment and durability:** browser/OS versions, manual dates, deployed revision/effective mode and actual document OT type remain UNKNOWN. Legacy ShareJS and history-OT have distinct paths; one cannot establish coverage of both. Comment anchors/messages persist separately, and refresh checks do not prove restart durability or failure-ordering behavior. No runtime restarts or deployment-state inspection occurred. Historical deployment documentation is not proof of runtime configuration.
- **Automation:** frontend assertions passed (42, exit 0) despite JSDOM/CodeMirror `getClientRects` runtime errors; browser geometry remains unverified. Existing peer/deprecation warnings were not suppressed. Cypress component tests and database-backed acceptance suites were not executed locally for #16. Component mocks do not prove live multi-service synchronization. Such acceptance suites may run migrations and need separately authorized disposable services; never point them at institute/user databases.
- **Sanitization tradeoffs:** neutral presence legends obscure original participant badges; full TC-13/14 status strips cover hostname overlays and footer/navigation information. OCR checks share recognition limitations and are not universal secret detection; selected visual review is not exhaustive human frame inspection. Original/derivative hashes establish provenance, not pixel equality after redaction. The package report documents aggregate versus retained per-frame verification records. Old attachment removal is unconfirmed and owned by the repository owner; it does not hold this PR.

## Final status

**Manual: 30 PASS / 0 FAIL / 0 BLOCKED / 0 NOT RUN**, within the executed UI scope. Historical #16 automation remains **799 PASS / 7 FAIL** plus the separate **60/60** diagnostic; the accepted-mode supporting result is **415/415 from #126**. Evidence and manual UI rows are accepted by the maintainer. Path/length corrections are prepared; staging integration, fresh CI and marking ready remain separate approval-controlled actions. Follow [CONTRIBUTING.md](../../CONTRIBUTING.md) for submission; this record makes no parent Issue #15 completion claim.
