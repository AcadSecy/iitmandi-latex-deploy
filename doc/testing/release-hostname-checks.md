# Signed-in checks on the release hostname

On 11 December 2026 four test accounts on `https://latex.iitmandi.ac.in` became available. These checks needed signed-in users through the Institute proxy, so they could not run before. This page records them for #231, #112 and #109, and the proxy's refusal of the compile log, found while checking #49. The reconnect matrix for #51 is in [reconnect-51.md](reconnect-51.md#release-hostname-11-december). The spelling checks for #48 are in [spellcheck-context-48.md](spellcheck-context-48.md#release-hostname-11-december).

## Environment

- **Site:** `https://latex.iitmandi.ac.in`, through the Institute's Apache proxy.
  - Answers from the app carry `Server: nginx/1.24.0 (Ubuntu)`.
  - Answers the proxy makes itself carry `Server: Apache`.
  - The site sends `methodOverride: true`, so #231 is deployed.
- **Client:** a cloud container outside the Institute network. Headless Chromium through Playwright; for #112, Node's `fetch`.
- **Accounts:** four LDAP test accounts. Their names, emails and passwords are not recorded here.
- **Data:** every check made its own throwaway project and deleted it at the end. The deletes answered 200 or 204.

## #231: PUT and DELETE through the proxy

The run used [`deploy/server/operations/check-method-override.mjs`](https://github.com/AcadSecy/iitmandi-latex-deploy/blob/4c621b985edcb34b8ef86261eacb680b717f8c2f/deploy/server/operations/check-method-override.mjs), from commit `4c621b9`. It ran at 06:39 UTC with two accounts in Chromium.

| Check | Sent | Answer | Server |
| --- | --- | --- | --- |
| The page turns on method override | `ol-ExposedSettings.methodOverride` | `true` | – |
| Delete a file | `POST /project/…/doc/…?_method=DELETE` | 204 | nginx (app) |
| Change a collaborator's role | `POST /project/…/users/…?_method=PUT` | 204 | nginx (app) |
| Remove the collaborator | `POST /project/…/users/…?_method=DELETE` | 204 | nginx (app) |
| Revoke a pending invite | `POST /project/…/invite/…?_method=DELETE` | 204 | nginx (app) |
| Restore the project from the Trash | `POST /project/…/trash?_method=DELETE` | 200 | nginx (app) |
| For comparison, a raw `DELETE /project/…/trash` | `DELETE` | 403 | Apache (proxy) |

All seven checks passed, and the throwaway project was deleted.

## #112: the session boundary

The check is [`fixtures/live-sessions-112.mjs`](fixtures/live-sessions-112.mjs). It ran at 06:41 UTC, with one cookie jar acting as one browser and two accounts, A and B ([results](evidence/issue112-release-hostname.json)).

To keep session ids out of the record, sessions are named S1, S2 and so on, in the order they appear. Every row passed.

| Step | Request | Result | Session |
| --- | --- | --- | --- |
| Signed out, open a protected page | `GET /project` | 302 → `/login` | S1 |
| Signed out, open a page with a return URL | `GET /project?archived=1` | 302 → `/login` | S1 |
| A signs in | `POST /login` | 200, redirect to `/project?archived=1` (the return URL is kept) | **S2, a new id** |
| Signed in | `GET /user/personal_info` | 200, A | S2 |
| Refresh | `GET /project`, then `/user/personal_info` | 200, still A | S2, unchanged |
| Sign out | `POST /logout` | 200, redirect to `/login` | the session ends |
| After sign-out | `GET /user/personal_info` | 401 | S3 (anonymous) |
| After sign-out | `GET /project` | 302 → `/login` | S3 |
| **A's old cookie, replayed after sign-out** | `GET /user/personal_info` | **401** | |
| B signs in on the same browser | `POST /login` | 200, redirect to `/project` | **S4, a new id** |
| Signed in as B | `GET /user/personal_info` | 200, B | S4 |
| A signs in over B, without signing out | `POST /login` | 200, redirect to `/project` | **S5, a new id** |
| Who is signed in | `GET /user/personal_info` | 200, A | S5 |
| B's cookie from before A signed in over it | `GET /user/personal_info` | 401 | |

**Session cookie:** `iitmandi_latex_test.sid`, `HttpOnly; Secure; SameSite=Lax`. It expires after 5 days.

The release hostname behaves as the disposable stack did on 10 December:
- Every sign-in issues a new session id.
- Sign-out ends the session on the server, so a copied cookie stops working.
- Signing in over another account replaces that account's session as well.

## #109: two editors, an idle socket and ZIP transfers

The check is [`fixtures/live-collab-109.mjs`](fixtures/live-collab-109.mjs). It ran at 06:52 UTC, with an owner and a collaborator in two Chromium contexts ([results](evidence/issue109-release-hostname.json); [the refused upload](evidence/issue109-release-hostname-refused-upload.json)).

The project came from a thesis-like source ZIP of 2.1 MiB, uploaded from the browser. It held:
- six chapters with `\input` and a `.bib` file;
- four plot figures and four photo-like figures, all PNG.

Every check passed.

| Check | Result |
| --- | --- |
| Upload the ZIP as a new project (`POST /project/new/upload`) | 200 from the app, 2.1 MiB in 3.7 s |
| Collaborator joins through an invite | 200 |
| First compile, on opening the project | 200, `success`, 12.8 s after opening, 11 output files |
| Real-time transport, both browsers | one WebSocket each (`wss://…/socket.io/1/websocket/…`), no long-polling |
| Owner's edit reaches the collaborator | 2.1 s |
| Collaborator's edit reaches the owner | 0.6 s |
| Both browsers idle for 150 s | Both sockets stayed open: 6 heartbeats each, no reconnect, no connection message on screen |
| Edits after the idle period | 0.5 s and 0.4 s |
| Both editors hold the same text | identical |
| Download the project as a ZIP | 200 from the app, 2.1 MiB in **32.7 s**, 16 files |
| The ZIP against the upload | every uploaded file present at its size; only `main.tex` changed, by the four edits |
| Signs of a proxy login loop | none: no 401 or 407, no redirect to another host, no return to `/login` in either browser |

**A representative ZIP can be refused at the proxy.**
- **The refused upload:** the first attempt used an 8.1 MiB ZIP whose figures were noise images. Apache answered **403** in 3.4 s, and the project was not made.
- **The cause:** the ZIP contains lines that start with `--` and are longer than the browser's form boundary. That is ModSecurity rule 200004, which the server README describes under "Upload limits".
- **How common it is:** compressed figures produce such lines by chance. The first seed of the 2.1 MiB plot-and-photo ZIP had one too, and only the second did not.
- **What users see:** a student whose ZIP happens to contain such a line gets "Upload failed" with no reason. The fix is the proxy change already requested from DCS in #164, `SecRuleRemoveById 200004`.

**Download time.** The 32.7 s download of a 2.1 MiB project was slow beside the 3.7 s upload. At 07:15 UTC the same ZIP was uploaded again as a new project and downloaded three times in a row:

| Download | Headers arrived | Whole ZIP |
| --- | --- | --- |
| ZIP, first | 0.4 s | 29.4 s |
| ZIP, second | 0.5 s | 24.2 s |
| ZIP, third | 1.0 s | 3.0 s |
| For comparison, the editor's largest script (1.0 MB, a static file) | 0.4 s | 1.8 s |

The proxy moves 1 MB in under 2 s, and the third ZIP took 3 s. So the time is spent while the app gathers the project's files into the ZIP, not in the proxy. The app sends the headers first and then streams the ZIP as it reads each file. Why the third download was fast is not known from outside: it may be a cache on the host. The host's logs for the project download around that time would show where the 25 s go.

**The proxy refuses some uploads by their name.** The same 2.1 MiB ZIP was uploaded under different names:

| Name | Answer |
| --- | --- |
| `zip timing 109.zip`, three times | 403 from the proxy, twice; once a 502 with no `Server` header |
| `zip timing 10.zip`, `zip timing 1099.zip` | 403 from the proxy |
| `zip-timing-109.zip`, three times | 200 from the app |
| `zip_timing_109.zip`, `thesis final.zip`, `my thesis.zip`, `live-check-109-….zip` | 200 from the app |

A one-file ZIP was accepted under `tiny zip.zip`, `Thesis (final).zip`, `tiny%20zip.zip` and four other names. Spaces alone are not the cause, and the result for a name is the same every time. A likely reading is the Core Rule Set's Unix command-injection rules, which look for a command word such as `zip` followed by a space and an argument. The proxy's log for these uploads would confirm it. If so, the same rules can refuse other text a user types, such as a project name, a file name or a chat message. This was added to the DCS request in #164.

**Connections reset.** From about 07:18 UTC, some requests from the test client were reset (`ECONNRESET`) and one sign-in page did not load, while other requests in the same minutes worked. It happened again several times until about 07:25, during the first #51 run ([reconnect-51.md](reconnect-51.md#release-hostname-11-december)). The second run, from 07:26, had none. The first resets came right after the refused uploads, so the proxy may hold back a client after repeated refusals, or limit how many connections one address may open. DCS can tell from its configuration and logs. Either way, a student would see it as pages that fail to load now and then.

## The proxy refuses the compile log

**What happens.** The proxy answers **403** to every request for a URL that ends in `.log`. The editor fetches the compile log as `…/output/output.log`, so on the release hostname:
- **Logs pane:** it gets no log. A compile with an undefined command showed "All logs 0, Errors 0, Warnings 0".
- **Errors and warnings:** LaTeX's are not shown, and no line in the editor is marked. BibTeX's still are, since they come from `output.blg`.
- **Project health panel (#49):** it reports "The compile log could not be read, so nothing could be checked."
- **Other logs and files:** the `output.log` link uses the same URL, so it is refused too.

The PDF and the other output files load normally ([results](evidence/issue49-release-log-refused.json)).

| Logs pane after a compile with an undefined command | Project health panel on the #49 project |
| --- | --- |
| ![Logs pane with no entries](evidence/issue49-release-log-pane-empty.png) | ![Panel says the compile log could not be read](evidence/issue49-release-health-panel-log-refused.png) |

**How it was found.** The #49 project compiled to 130 pages, but the panel never reached "Checked the whole log of the last compile".

| Request | Answer | From |
| --- | --- | --- |
| `output.pdf` of a compile | 200 | the app |
| `output.aux` of the same compile | 200 | the app |
| `output.log` of the same compile | **403**, 199-byte HTML page | the proxy |

Signed-out requests to made-up paths show the rule:

| Ending | Signed-out answer |
| --- | --- |
| `.log`, also with a query string | **403** from the proxy |
| `.bak`, `.sql`, `.ini`, `.conf` | **403** from the proxy |
| `.logx`, `.blg`, `.aux`, `.txt`, `output.log/` | the app's redirect to sign-in |

These are the extensions the OWASP Core Rule Set restricts by default (`tx.restricted_extensions`, rule 920440). The proxy's own log would confirm the rule id.

**What fixes it.** A proxy change from DCS, as narrow as possible: allow `.log` only for compile output, for example

```apache
SecRule REQUEST_FILENAME "@rx ^/(download/)?project/[0-9a-f]{24}/(user/[0-9a-f]{24}/)?build/[0-9a-f-]+/output/output\.log$" \
    "id:1000920,phase:1,pass,nolog,ctl:ruleRemoveById=920440"
```

The rule must load before the Core Rule Set, so that it runs first. The id is only an example and must not clash with the Institute's own rules. This was added to the DCS request in #164. Serving the log under another name from the app would also work, but it would go around a proxy rule, so it should be the team's decision if DCS cannot make the change.

## Not covered here

- Networks inside the Institute. Every request came from outside.
- More than two simultaneous editors.
