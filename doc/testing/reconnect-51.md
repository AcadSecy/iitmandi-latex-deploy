# Reconnect and unsaved-change baseline

The editor retains pending and in-flight operations in the browser. `UnsavedDocsProvider` checks pending state, warns on unload and locks the editor after a configured stall. The default threshold in the code depends on the connection rollout and account tier. The existing `intermittent-connection-improvements` rollout can store the original document and queued operations in tab-scoped session storage. It keys the records by account, project and document, clears them when acknowledged, and clears the active tab's records on sign-out. The test below uses a disposable document and two signed-in accounts to establish what survives a temporary transport interruption.

## Observed behavior

The fixture ran against a loopback-only test deployment on the Institute amd64 server at image revision `0cf789ca2328f64addc3b15266b062c5fe661e2b`. The spelling and reference changes were outside the test. The inspected connection manager, unsaved-context and editor transport files matched `staging` at `ef2bb8a264`.

1. The owner typed a marker and the document service acknowledged content containing it.
2. The owner's browser lost its socket and HTTP connectivity. It accepted another text edit in memory, while the server ZIP lacked that marker. The unsaved `beforeunload` handler cancelled a synthetic unload event.
3. The second account inserted a different comment at the same document position while still connected. The server recorded that edit.
4. When the first browser reconnected, both new markers appeared exactly once in the server copy. The owner downloaded the source ZIP and reloaded the editor, with both markers still present.

[Headless recording](evidence/issue51-reconnect.webm) · [Repeatable browser fixture](fixtures/reconnect-51.mjs).

Earlier test iterations hit the download rate limit while polling the ZIP endpoint. The fixture now polls the test stack's document service and downloads the ZIP at the proof points.

## Running editor with local download

A headless, two-account run on the Institute amd64 test stack used the cached `0cf789ca` server and a locally built frontend containing draft commits `2e63539d` and `def0f85f`. The published candidate images still need separate validation.

- During a short interruption, the warning identified changes in `main.tex` waiting to sync. The server ZIP lacked the pending edit, and the editor offered a UTF-8 `unsaved-main.tex` containing it. The warning cleared after both users' inserts reached the server once and survived reload.
- During a second interruption longer than 33 seconds, both users replaced the same line. The editor locked and the local download still contained the disconnected user's replacement. The unload warning fired. A forced reload after the outage kept the other user's replacement on the server. The local replacement was available in the download.
- An earlier run verified the local download and timed out waiting for the first edit to sync after a synthetic unload event during the short outage. The revised fixture checks unload during the long-outage case and exercises the existing retry action when shown.

## Reproduce

Start an isolated test stack with its own MongoDB, Redis and synthetic LDAP accounts. Bind it to loopback and use a container name such as `latex51-candidate`. If the test stack is remote, open a loopback SSH tunnel. The fixture requires two generated `username password` lines in a private file. The second listed account becomes project owner, and the first becomes the invited editor. Use an address from the disposable LDAP domain. The fixture grants the invited editor membership to the newly created synthetic project. It requires Playwright, headless Chrome, Python 3 and Docker access to the isolated container.

```bash
LATEX_PREVIEW_URL=http://127.0.0.1:18082 \
LATEX_PREVIEW_CONTAINER=latex51-candidate \
LATEX_PREVIEW_ACCOUNTS=/path/to/disposable-ldap-accounts.txt \
LATEX_PREVIEW_COLLABORATOR_EMAIL=b00001@students.iitmandi.ac.in \
LATEX_PREVIEW_VIDEO_DIR=/tmp/latex51-recordings \
CHROME_BIN="$(command -v google-chrome)" \
node doc/testing/fixtures/reconnect-51.mjs
```

Set `PLAYWRIGHT_MODULE` to the installed Playwright package path if it is outside this repository. Set `LATEX_PREVIEW_SSH` to the test host's SSH alias if Docker runs remotely. Only the synthetic test container should match `LATEX_PREVIEW_CONTAINER`.

## Acceptance matrix with access changes

[`fixtures/reconnect-51-matrix.mjs`](fixtures/reconnect-51-matrix.mjs) runs the remaining cases in one headless Chrome session against a loopback-only test stack on the Institute amd64 host. The server image is the CI image for `ef2bb8a264` with this branch's frontend rebuilt from source. Three generated local accounts take part: the project owner, a collaborator who joins through the normal invite and dashboard accept, and an unrelated account. Read-only and removal go through the owner's member routes, so permissions are exercised as in production. Network loss is Playwright's offline mode plus closing the editor socket. An in-flight edit is one whose update left the browser and was held back at the socket, so it is never acknowledged.

The run on 7 December 2026, with the frontend at `6c10f3c4`, passed 84 checks with none failing. It also recorded 13 observations, such as which dialog appeared. The same access cases on `3d6e397e`, before the change below, failed 4 checks. Each failure was a download still offered after removal or after the session changed.

![Removed while offline, before and after](evidence/issue51-removed-before-after.png)

| Case | Result |
| --- | --- |
| Short outage | Warning names `main.tex`. The download is `unsaved-main.tex`, byte-identical to the editor buffer and to the server copy after reconnect, UTF-8 without a byte-order mark, with Hindi and accented text intact. The editor replaces emoji with U+FFFD before the text reaches the buffer, so the download holds U+FFFD too. Leaving the page raises the browser's leave-page dialog. The edit is saved once, then the warning and download clear. |
| No buffer | 17 seconds offline with no edits: no warning, no download, no leave-page warning. |
| In flight only | While still connected, the saving warning appears after 15 seconds with the download. The download matches the buffer; the edit is saved once after release. |
| Two accounts | The offline download holds only the local edit. After reconnect both edits are on the server once, the ZIP's `main.tex` matches the server, both editors converge and reload keeps both. |
| Different document | Each document gets its own warning and its own `unsaved-` file with only its text. Selecting `sample.bib` while `main.tex` is pending offline shows the loading panel until the connection returns, and the `main.tex` copy stays available. |
| Longer outage | The editor locks after about 32 seconds. The download is still byte-identical at 75 seconds, and the edit is saved once after reconnect. |
| In flight past the 45 second timeout | The download is offered at first. After the timeout the editor shows its out-of-sync dialog instead, which lists the local text under Show Local File Contents. Reopening loads the server copy without that edit. It is never applied twice. |
| Forced reload | Both accounts replace the same line while one is offline. The download holds the local replacement. After a forced reload the server text wins and the local replacement is gone, so the downloaded file is the only copy. Nothing is kept in local storage, session storage, IndexedDB or the cache. |
| Read-only | After the owner makes the collaborator read-only during the outage, the edit is not applied, the out-of-sync dialog appears, no download is offered and the editor stays read-only after reload. |
| Removed while connected | The removal notice appears and the download is withdrawn. The held edit never reaches the server. |
| Removed while offline | On reconnect the server turns the session away. The edit is not applied, no download is offered and the project returns 403. |
| Session ends or another account signs in | While edits are pending offline, another tab signs out, or signs out and signs in as the unrelated account. On reconnect the download is withdrawn and the edit is not applied under either account. |
| Different account | The unrelated account in the same browser sees no warning, no download and no earlier text in browser storage, and cannot open the first project. |

The first matrix run, on `3d6e397e`, found that a collaborator removed while offline still had the download after reconnecting. The real-time service rejects that session as not authorized, the same as a signed-out session or one that now belongs to another account. The download is now withdrawn when the connection is rejected that way, when the project is deleted and when the removal event arrives. A maintenance restart keeps it.

Eleven component tests pass in headless Electron. Four of them cover the withdrawal, and three of those four fail without the change.

## Published image, 11 December

The matrix ran again on 11 December, against the image CI published for `staging` at `aa8c2a5` (`ghcr.io/acadsecy/iitmandi-latex-server:aa8c2a555a830a1d9c8b56a28309f8246bd816c3`), which holds #230's recovery code. It used a disposable server-profile stack in a cloud container, three local accounts and headless Chromium through Playwright. All 84 checks passed and none failed, with the same 13 observations as the run on 7 December ([results](evidence/issue51-matrix-aa8c2a5.json)).

| Short outage | Longer outage, editor locked |
| --- | --- |
| ![Changes to main.tex are waiting to sync, with Download local copy](evidence/issue51-aa8c2a5-offline-warning.png) | ![Connection lost with unsaved changes](evidence/issue51-aa8c2a5-locked.png) |

Two cases were added to the fixture afterwards and run on their own with `LATEX_PREVIEW_ONLY`.

**Overlapping replacements without a reload (S6b).** While the collaborator is offline, both accounts replace the same first line, and the collaborator then reconnects without reloading. All 7 checks passed:
- The offline download held only the collaborator's replacement.
- After reconnect the old line was gone. Both replacements were kept once each, joined on one line: `% R51-S6B-COLLAB% R51-S6B-OWNER`. The rest of the document was unchanged.
- Both editors showed the server text without a reload, and the server ZIP matched it.
- The warning and the download cleared. A later reload kept the joined line.

Nothing marks the joined line as a conflict, so whoever reads it next has to choose between the two. This is how the editor merges two replacements of the same text. Neither edit is lost.

**Switch to another member of the project (S10b, `member-account`).** While the collaborator's edit is pending offline, another tab of the same browser signs out and signs in as the project owner, who is also a member. On reconnect:
- The editor showed no dialog and no download.
- The pending edit was saved to the server.
- Project history names the **owner** as the author of the inserted text, although the collaborator typed it.

This confirms what the code reading below predicted. The text is not lost, but it is saved under the wrong name. It needs a fix in the editor's reconnect: pending edits should be sent only for the account the page was opened as. Until then, on shared computers people should use Sign out and close the tab, not sign in over someone in another tab. The [fix](#fix-pending-edits-go-only-to-the-account-that-opened-the-page) is below.

**Also to follow up.** When the server turns a session away, the editor shows its "Please wait. We're performing maintenance on IIT Mandi LaTeX…" dialog. That happens when a collaborator is removed while offline, or when the session changes to an unrelated account during an outage. Nothing is lost or applied wrongly, but the dialog gives the wrong reason. The same fix changes the dialog.

## Release hostname, 11 December

The matrix ran on `https://latex.iitmandi.ac.in` itself, through the Institute proxy, with three test accounts. The code was as deployed on 11 December, without the fix below ([results](evidence/issue51-release-hostname.json)).

**First run, all cases, 07:10 to 07:25 UTC.** 78 checks passed, 7 failed, 12 observations. Neither failure group is a reconnect problem:
- **The collaborator was a site admin.** The server image sets `ADMIN_PRIVILEGE_AVAILABLE=true`, which gives site admins owner access to every project. So S7's role change and S8's removal could not take the collaborator's access away. The fixture now says the collaborator must not be an admin.
- **Connections reset.** S6, S6b, S8 and S10b `member-account` stopped on connection resets between the client and the proxy ([Release hostname checks](release-hostname-checks.md)).

Every other case passed through the proxy: S1 to S5b, S9, S8a, S10 and the two other S10b variants. That covers short and long outages, the lock, in-flight edits, the two-account conflict, another document, and a collaborator removed while online.

**Second run, 07:26 to 07:31 UTC.** It repeated S6, S6b, S7, S8a, S8 and S10b, with a collaborator that is not an admin. There were no resets, and 49 checks passed, with 12 observations.
- **S7:** the read-only collaborator's edit was not applied. The editor showed the out-of-sync dialog and went read-only, and a reload kept it read-only.
- **S8:** the removed collaborator's edit was not applied, and the project then answered 403.
- **S10b `member-account`:** the two failures. The pending edit was saved, and history named the owner, although the collaborator typed it. This is the bug the fix below closes, now seen on the release hostname as well.

## Fix: pending edits go only to the account that opened the page

This fixes S10b `member-account` and the misleading dialog above ([results](evidence/issue51-fix-user-changed.json)).

**What changes.**
- **Editor, on connect:** it tells the real-time service which account the page was opened as. The socket query carries `userId`, or `anonymous-user` for a page opened signed out with a share link (`connection-manager.ts`).
- **Real-time service, before joining the project:** it compares that id with the account of the browser's session. If they differ, it rejects the socket with `user changed` and disconnects it, as it already does for an ended session (`services/real-time/app/js/Router.js`).
  - The project is never joined, so no pending edit is sent.
  - A page loaded before this change sends no id and is not checked, so a deploy does not turn away editors that are already open.
- **Editor, when rejected:** it treats `user changed` like an ended session. The download is withdrawn, as before.
- **The dialog:** a session that the service turns away now says so, with a Reload editor button, instead of the maintenance text. This covers a sign-out, another account signing in, and a collaborator removed from the project. They reach the editor as one state, so one text covers all three:

  > **Your session in this editor has ended**
  > You may have been signed out, another account may have signed in on this browser, or your access to this project may have changed. Changes in this tab that were still waiting to sync have not been saved. Reload the editor to continue.

**Real-time service, on the published image.** The changed `Router.js` ran in the `aa8c2a5` image against Redis and a stand-in web API. The sessions were written to Redis and signed as the web service signs them.

| Case | Published image | With the change |
| --- | --- | --- |
| Page opened by the signed-in account | joins | joins |
| Page sends no account (loaded before the change) | joins | joins |
| Page opened by another account | **joins** (the bug) | rejected, `user changed`; the web join is never called |
| Page opened signed out, an account now signed in | joins | rejected, `user changed` |
| Page opened signed out with a share link, still signed out | – | joins |
| Page opened signed in, the session now signed out with a share link | – | rejected, `user changed` |
| No session cookie | rejected, `invalid session` | rejected, `invalid session` |

`services/real-time/test/acceptance/js/ExpectedUserTests.js` covers the same cases for the real-time acceptance suite.

**Browser matrix with the change.** The changed `Router.js` and an editor bundle with the two `connection-manager.ts` changes were mounted into the `aa8c2a5` image. The dialog change was not put into that bundle, so the screenshots still show the maintenance text. `test/frontend/features/ide-react/components/modals/force-disconnected.test.tsx` covers the dialog instead, and CI runs it.
- **S10b, all three variants:** the server rejected the changed session, the download was withdrawn, and the pending edit was not saved under any account. `member-account` now passes, where the published image saved the edit under the owner's name.
- **The full matrix:** 96 checks passed and one failed, with 15 observations.
  - **The failure was in the fixture.** In S6b, the replacement lines shared text with the line they replaced: `% R51-S6-OVERLAP-OWNER` became `% R51-S6B-OWNER`. The editor sends a replacement as the smallest change, so the owner's edit reached the server as "remove `-OVERLAP`, add `B`". The collaborator's whole-line replacement then removed the rest of the old line, which left `% R51-S6B-COLLABB`.
  - **Nothing was lost.** Each side's change was kept, character by character.
  - **The fix:** S6b now uses lines that share nothing with the old line after its `%`. S6 and S6b ran again: 15 checks passed and none failed. The first line came out as `%s6b collab side%s6b owner side`.

## Limits

- This is not offline-first reconciliation. When overlapping edits meet a forced reload, the server's text wins and the local text survives only in the downloaded file.
- Once the server turns the session away, the user's own unsynced text is no longer offered as a file, including when their session simply expired. It stays visible in the open tab until the page is left.
- An edit in flight past the 45 second timeout is recoverable only from the out-of-sync dialog.
- Nothing is stored in the browser by default. The upstream `intermittent-connection-improvements` rollout is off here, since the settings carry no override for it. Before it is enabled, the items below were reviewed and settled in unit tests (the flag itself stays off pending a real-server run):
  - **Shared devices and expiry (settled in unit tests):** `services/web/frontend/js/infrastructure/offline-backup-storage.ts` scopes keys to account, project and document, sweeps foreign-account and malformed records on read and page load (including `login-watch.ts` for dashboard, settings, marketing, login and logout pages), clears all backups on sign-out and propagates a random sign-out marker in `localStorage` so other open tabs clear immediately via the `storage` event (or on next read/write if the event was missed) and stop rewriting. `ConnectionProvider` clears backups immediately on `invalid session` (with the sign-out marker) and `user changed` (current tab only, so a newly signed-in account in another tab is not wiped). Records carry `updatedAt` and expire after 24 hours; expired records are removed and never sent.
  - **Toolbar download access rule (settled in unit tests):** `services/web/frontend/js/features/ide-react/hooks/use-project-access-lost.ts` holds the shared rule (`project:access:revoked`, `not-logged-in`, `project-deleted`). Both `UnsavedDocs` and the source-editor toolbar download (`ToolbarLayout.Right` and `DownloadFileButton`) apply it, and `ToolbarLayout.Right` subscribes before a stall begins so an earlier revocation still hides the button.
  - **Lost write access and deleted projects (settled in unit tests):** `OpenDocuments` and `DocumentContainer` track `permissionsLevel` from `project:joined` and check buffered ops before replay or reconnect (matching `WebsocketController._assertClientCanApplyShareJsUpdate`). When a user is downgraded to `readOnly` (or `review` for untracked edits), nothing is sent, the backup is marked manual so reloads do not replay it, the server copy is loaded cleanly, and `UnableToSyncModal` shows a read-only message with Copy text (with a selectable textarea fallback) and Download local copy instead of Save as new file. Tracked edits for `review` and comment-only ops for `readOnly` still replay. When a project is deleted (`project-deleted`), `ForceDisconnected` shows the deleted-project message instead of maintenance, `LoadingError` notes unsaved changes when a backup exists in the tab, nothing is sent, and rule 3 blocks download and copy.
  - **Still left before switching the flag on:**
    - Quota-fallback records (`compact`, `manual`, and text-only string copies written when `sessionStorage` is full) omit `updatedAt` to fit; they are cleared by sign-out, cross-tab sign-out, session end, user switch and tab close, but have no 24-hour timestamp while the same tab stays open.
    - `sessionStorage` cannot be cleared from another tab after that tab has already been frozen/discarded by the browser until it wakes or reloads (the persisted sign-out marker clears it on next read, write or load).
    - A real-server, multi-tab browser run with the flag temporarily turned on in a disposable test stack is still needed to confirm cross-tab sign-out, session expiry + second-account login in the same tab, read-only downgrade while offline, deleted project while a backup exists, and toolbar download withdrawal during a stall.
    - Size limits for large documents and multi-document backups in `sessionStorage` (quota behavior) have only been exercised with mocked `QuotaExceededError`.

## Reproduce the matrix

Start a disposable stack bound to loopback, register three local accounts in it, and list them as `email password` lines in a private file: owner, collaborator, unrelated account.

```bash
LATEX_PREVIEW_URL=http://127.0.0.1:18077 \
LATEX_PREVIEW_ACCOUNTS=/path/to/three-accounts.txt \
LATEX_PREVIEW_OUT=/tmp/reconnect-51-matrix \
LATEX_PREVIEW_VIDEO_DIR=/tmp/reconnect-51-matrix/video \
node doc/testing/fixtures/reconnect-51-matrix.mjs
```

Set `LATEX_PREVIEW_ONLY` to a comma-separated list of case prefixes, such as `S8,S10b`, to run part of the matrix. Results go to `results.json` in the output folder.

The fixture changes and removes the collaborator's access through the member routes. When the site sends `methodOverride: true`, as the release hostname does since #231, it sends PUT and DELETE as `POST ?_method=`. The local copy itself sends no request: the browser builds the file from the text it holds.

The fixture refuses any address but `127.0.0.1` unless `LATEX_PREVIEW_ALLOW_REMOTE=1` is set. Then it also deletes the projects it made, and `LATEX_PREVIEW_PROXY` can give Chromium a proxy.

## Checks for the 23 November list

The review on #51 listed what had to pass before this left draft. The browser matrix above is the evidence from the running platform. The frontend tests below repeat each check that does not need a server, so they run on every pull request without one:

- `test/frontend/features/ide-react/unit/editor/unsaved-snapshot.test.ts` drives the real `OpenDocuments`, `DocumentContainer` and `ShareJsDoc` through a disconnect, a rejoin and the server's acknowledgement, with a fake socket in place of the real-time service.
- `test/frontend/features/ide-react/components/unsaved-docs/unsaved-docs-recovery.test.tsx` renders the real `UnsavedDocsProvider` with the alerts, clicks the download and reads the bytes the browser would save.

| Check | Running platform (matrix, 7 December) | Frontend test |
| --- | --- | --- |
| Byte-identical `unsaved-` download during network loss | Short outage, two accounts | The file is `unsaved-main.tex` and its bytes equal the UTF-8 encoding of the buffer |
| No download without buffered or unacknowledged edits | No buffer | Nothing offered for a clean document, an unknown one, or once the server has acknowledged the edit; offered for a pending edit and for one sent but not acknowledged |
| UTF-8, multi-byte and combining characters | Hindi and accented text | Devanagari, `e` plus a combining acute next to a precomposed `é`, CJK and a character outside the BMP come out byte for byte, with no byte-order mark and no normalisation |
| Leave-page warning with pending edits | Short outage, longer outage | The `beforeunload` event is cancelled while an edit is pending and not once it is acknowledged |
| Read-only once saving stalls | Longer outage | Read-only after 31 seconds unsaved, not at 30; the download is still byte-identical at 75 seconds; the permission comes back once the edit is saved |
| Different document | Different document | Each document's file holds only its own text; an open document without edits offers nothing |
| Different account | Session ends or another account signs in, different account | The download is withdrawn when the real-time service turns the session away (`not-logged-in`) |
| Forced reload and nothing stored by default | Forced reload | With the default settings nothing is written to local or session storage while editing offline, and the download writes nothing either |
| Never silently replace server text | Two accounts, forced reload | On rejoin after a collaborator's insert, the client sends only its own insert, moved past the other one, and the document holds both |

The tests were also run with the code deliberately broken, one change at a time: the snapshot offered without buffered edits, a byte-order mark added, the text normalised to NFC, the download kept after the session is refused, and the leave warning switched off. Each change made at least one of the tests fail.

Two checks cannot be made without the running platform and two browsers: reconnecting after a real outage, and comparing the project ZIP with the server after a two-account conflict. They rest on the matrix runs, the second of them on a published image ([Published image, 11 December](#published-image-11-december)). From reading the code, the real-time service would accept a switch to another account that is also a member of the project on reconnect, so the pending edit would be sent as the other account. The run on the published image confirmed this.

The local copy is the only way back to text that a forced reload drops. It is not a substitute for the server copy: it contains the user's own view of the document, without a collaborator's later changes.

## Still open on #51

- The editor has no saved state. It shows saving after 15 seconds, waiting to sync while disconnected, and the lock once unsaved changes stall, and shows nothing once the server acknowledges. It never claims Saved early, but there is no positive saved signal yet.
- The matrix has run on the release hostname through its proxy, on the code deployed before the fix ([above](#release-hostname-11-december)). Once the fix is deployed, S10b should run there again with three accounts that are not site admins.
- A pending edit is saved under another member's name if that member signs in on the same browser during the outage (S10b `member-account`, above). Fixed on this branch ([Fix](#fix-pending-edits-go-only-to-the-account-that-opened-the-page)); it holds on the release hostname once the change is deployed.
- A session the server turns away is told the site is under maintenance (above). Fixed on this branch with the same change (and `project-deleted` in `ForceDisconnected` now shows the deleted-project message instead of maintenance).
- Enabling `intermittent-connection-improvements`: shared-computer isolation, cross-tab sign-out propagation, 24-hour expiry on timestamped backups, the toolbar download access rule, and lost-write-access / deleted-project handling are now implemented and covered by unit tests (including a 60-round seeded two-device convergence test). The flag remains off until the items listed under [Limits](#limits) are verified on a disposable server stack.
