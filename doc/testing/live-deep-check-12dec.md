# Deep check of the live site, 12 December 2026

On 12 December 2026, between 04:30 and 07:45 UTC (10:00 to 13:15 IST), `https://latex.iitmandi.ac.in` was checked from outside the Institute. The check covered four things:
- which build the site runs;
- the timed post-deployment smoke check of #149;
- the #109 and #112 regressions;
- console errors in the editor.

**Files**
- Script: [`fixtures/live-deep-check-12dec.mjs`](fixtures/live-deep-check-12dec.mjs).
- Results: [`evidence/live-deep-check-12dec-results.json`](evidence/live-deep-check-12dec-results.json), from the third run.

## Environment

- **Client:** a cloud container outside the Institute network, with headless Chromium through Playwright. The #112 part uses Node's `fetch`. All traffic goes through the container's egress proxy, which re-signs TLS, so certificate chains seen here are not evidence.
- **Accounts:** four test accounts. Their names, emails and passwords are not recorded. Account 1 owned the project, account 2 was the collaborator, and accounts 3 and 4 ran the #112 check.
- **Data:** every project was named `zz-check-<UTC time>` and deleted at the end (see [Clean-up](#clean-up)).
- **Invitations:** the only invitation sent went to test account 2.
- **No changes:** no settings, passwords or admin pages were changed.

## What is deployed

**The site runs staging head `f9143f0`.** It therefore includes the merges of #228, #203 and #72.

| Evidence | What it shows |
| --- | --- |
| Report a problem page, signed out (`/report-problem`) | Version `f9143f0199af` |
| `HEAD /source`, signed in (the AGPL source archive) | 200, `X-Source-Revision: f9143f0199afef0578cf041c87a270f544a24e7b`, file `iitmandi-latex-f9143f0199af.tar.gz`, 57 MiB |
| Image CI built for that commit | Server image run [48727166876](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48727166876), which published `ghcr.io/acadsecy/iitmandi-latex-server:f9143f0199af…` and `:staging` at 06:40 UTC on 11 December. Its BuildKit manifest list was `sha256:2cc8b6ce0fefaecbdaedc14ce3b6912e49b70b3a67b04c55287488444f5f8354`. |
| Response headers | `Server: nginx/1.24.0 (Ubuntu)` from the app. No version header. |

**How the version is known.** The image build writes the commit into the `REVISION` file, and both the version and the archive header come from that file. So they name the commit the running image was built from.

**What could not be determined.**
- **The running container's repository digest.** It is visible only on the host (`smoke-check.py --container`), and the test accounts are not admins: `/admin` redirects them away.
- **Whether the digest matches CI's image.** Without the running digest, it cannot be compared with the one CI built.
- **Front-end asset hashes.** They cannot tell builds apart here:
  - the image build reused its cached webpack layer;
  - `f9143f0` changed no front-end code.

**What the three PRs change at run time.** #203 and #72 add documentation only. #228 changes two things:
- the default `OVERLEAF_APP_NAME`; the site shows "IIT Mandi LaTeX";
- the email reply-to setting, from `replyTo` to `replyToAddress`.

## Timed smoke check (#149)

Third run, 07:41:16 to 07:44:04 UTC (13:11 to 13:14 IST). Every step was done in the browser, as a student would do it. Each time runs from the first action to the visible result.

| Step | Time | Result |
| --- | --- | --- |
| Sign in | 5.2 s | From opening `/login` to the project list |
| Create a project | 7.8 s | New project → Blank project → Create, until the editor is ready. The automatic first compile answered 200 `success`. |
| Edit | 3.3 s | The author line was replaced (the template puts the account name there), and a line was typed. Measured until the server acknowledged the change. |
| Compile and see the PDF | 3.0 s | Recompile answered 200 `success`, and the PDF page showed the typed line |
| Download the PDF | 1.2 s | 200, `%PDF-`, 106 KB |
| Upload a small file | 2.0 s | 14.8 KB PNG through the file tree's Upload dialog. The upload answered 200, and the file appeared in the tree. |
| Download the source ZIP | 2.0 s | 200 from the app, 74 KB. It held `main.tex` (with the edit), `iitmandi-logo.jpg` and the uploaded PNG. |
| Open History | 1.4 s | Three versions listed, including the upload |
| Share; the second account opens the project and sees a live edit | 15.6 s | Invite from the Share dialog: 1.5 s. "Join project" on the second account's project list: 1.8 s. Collaborator's editor open: 7.9 s. Owner's new line on the collaborator's screen: 2.0 s after typing. |
| Delete the project | 4.0 s | Trash, then Delete in the Trash, from the project list |

Earlier runs:
- **Run 2, 07:36 UTC:** the timings were close to these (sign in 6.7 s, create 7.9 s, compile 3.0 s, ZIP 2.0 s).
- **Run 1, about 07:30 UTC:** sign in 7.1 s, create 11.6 s.

Screenshots, at half size, with the account name and user badges painted over:

| Editor and PDF after the compile | History | Collaborator sees the live edit |
| --- | --- | --- |
| ![Editor with the compiled PDF](evidence/live-deep-check-12dec-editor-pdf.png) | ![History with three versions](evidence/live-deep-check-12dec-history.png) | ![Collaborator's editor with the owner's line](evidence/live-deep-check-12dec-collaborator-live-edit.png) |

## Failures and problems

1. **Report a problem still sends reports to a mailbox on `iitmandi-latex.test`.** That is a reserved test domain, so reports cannot be delivered. This is the blocker from 7 December, and it is unchanged.

2. **Occasional 502 answers with no `Server` header.** Five were seen in about 3 hours of light use:

   | Time (UTC) | Request | Effect |
   | --- | --- | --- |
   | about 04:39 | `/js/runtime-….js` on the sign-in page | Sign-in still worked |
   | about 07:30, run 1 | An editor SVG image | None visible |
   | about 07:30, run 1 | `PUT /editingSession/…` | Console error |
   | 07:37, run 2 | A JavaScript chunk, `/js/2313-….js` | **The collaborator's editor did not load within 90 s.** A student would have had to reload. |
   | 07:42, run 3 | `PUT /editingSession/…` | Console error |

   - **Not the app:** the app's answers carry `Server: nginx`.
   - **Not Apache:** the proxy's own refusals carry `Server: Apache`.
   - **Source unknown:** these 502s may come from the Institute proxy or from this container's egress proxy, and that cannot be told apart from here. The 11 December check saw one too ([release-hostname-checks.md](release-hostname-checks.md)).
   - **How to settle it:** the proxy's error log at those times would show whether they came from the Institute proxy. A check from inside the campus network would also tell.

3. **The proxy refuses the compile log.** Every editor load logs one console error: 403 from Apache for `…/output/output.log`. This is the known ModSecurity rule 920440 refusal, already raised with DCS in #164. Apart from it, the editors loaded without console errors, except for the 502s above.

4. **The share step failed in runs 1 and 2. Neither failure was in the share feature.**
   - **Run 1:** a script error. The Share dialog was left open, so the owner's next click timed out. The collaborator had already joined and connected.
   - **Run 2:** the collaborator's editor did not load, because of the 502 on a script chunk (item 2).

   The script was fixed and run 3 passed.

## Regressions

**#109, live collaboration and transfers through the proxy: passed.**
- **Real-time transport:** each browser had one WebSocket (`wss://…/socket.io/1/websocket/…`) and no long-polling.
- **Edits:** the collaborator's edit reached the owner in 0.5 s.
- **Idle:** after 90 s idle, both sockets were still open (4 and 3 heartbeats), with no connection message on screen. Edits then took 0.9 s and 0.7 s.
- **Consistency:** both editors held identical text.
- **Login loop:** no signs of one (no 401 or 407, no redirect to another host, no return to `/login`).
- **Transfers:** the upload, the ZIP and the PDF all went through the proxy normally.
- **Not re-tested:** the large-ZIP ModSecurity refusal (rule 200004).

**#112, session behaviour: passed.**
- **What ran:** [`fixtures/live-sessions-112.mjs`](fixtures/live-sessions-112.mjs), unchanged, with accounts 3 and 4.
- **Result:** all 15 rows passed, the same as on 11 December:
  - a new session id at each sign-in;
  - sign-out ends the session on the server, so a replayed cookie gets 401;
  - signing in over another account replaces that account's session.
- **Record:** the rows are under `sessions112` in the results JSON.

## Clean-up

**Projects made.** Six projects named `zz-check-…`, all owned by account 1:
- three while finding the editor's controls (04:3x UTC), each deleted at once (trash 200, delete 200);
- one in each of the three runs, each deleted from the project list.

**Checked after the last run.**
- The project list API (`POST /api/project`, which includes trashed projects) shows **no `zz-check-` project** for account 1 or account 2.
- The last project's URL answers 404.

## Not checked

- **The running image's repository digest:** it needs the host (`smoke-check.py --container … --expect-digest`).
- **Networks inside the Institute:** every request came from outside, through this container's egress proxy.
- **Delivery of the invitation email** and of Report a problem mail.
- **More than two simultaneous editors.**
- **Large uploads**, and the proxy's name-based upload refusals from 11 December.
- **Mobile layouts.**
- **The second check after the first monitored period**, which #149 also asks for.

## Running it again

```sh
export PATH=/opt/node24/bin:$PATH
node doc/testing/fixtures/live-deep-check-12dec.mjs <accounts-file> [evidence-dir] [prefix]
```

**Accounts file.** One account per line: `login password`. Lines ending in `:` are skipped. The #112 part runs `live-sessions-112.mjs` and passes it accounts 3 and 4 through a named pipe, so no credentials are written to disk.

**Options.** These environment variables are optional:
- `LATEX_URL`, the site to check;
- `LATEX_PROXY`, the proxy Chromium uses (default `$HTTPS_PROXY`);
- `LATEX_IDLE`, the idle time in seconds (default 90);
- `LATEX_EXPECT_COMMIT`, the commit the site should report (default `f9143f0`).
