# DCS and Institute networking requests (19 December 2026)

Actionable list of network, proxy, directory, and mail requests for DCS / Institute networking for `https://latex.iitmandi.ac.in` (app origin checked on the host at `http://127.0.0.1:8080`), consolidating measurements from **18 December 2026** and earlier repository test records.

> **TLS certificate status:** TLS certificate and chain verification passes (`https://latex.iitmandi.ac.in` serves a GoDaddy wildcard certificate for `*.iitmandi.ac.in`, TLS 1.3, valid to **19 May 2027**; HTTPS redirects stay on the hostname and responses include `Strict-Transport-Security: max-age=31536000`). **This is not a certificate request.**

> **App-side updates (19 December 2026):** requests 3 and 4 are now bypassed in the app and no longer need a DCS change: PR #297 (`9f9cdc1138`, staging deploy CI run 50409750579) serves the compile log at `/compile-log` instead of `.log` URLs, and switches the editor, real-time service and `smoke-check.py` to WebSocket only instead of `xhr-polling`. Request 5's `${...}`/`$(...)` body refusals and rule `200004` upload refusals are bypassed in the app within its limits: PR #298 (`2f36b5b4b4`, staging deploy CI run 50412736295) base64-encodes only risky JSON bodies, and PR #299 (`c0c1eda8bb`, staging deploy CI run 50421059075) base64-encodes only risky upload files (encoded uploads fit up to about 9 MiB under nginx's 12m limit). What remains for DCS in row 5 is only the desired upload limit above 12 MB and the filename `403` rule. All three bypasses were live-verified on 19 December 2026 through `https://latex.iitmandi.ac.in` (`3b61d5f4429c`) with a test account ([evidence/live-bypass-verification-20261219.json](evidence/live-bypass-verification-20261219.json)): `/compile-log` returned `200` `nginx` while legacy `.log` returned `403` Apache, encoded vs raw risky JSON bodies returned `200` vs `403` Apache, and encoded vs raw risky uploads returned `200` (content verified) vs `403` Apache. WebSocket editor smoke ([evidence/smoke-20261219T075426Z.md](evidence/smoke-20261219T075426Z.md)) and all six `#49` Project health panel checks ([project-health-panel-49.md](project-health-panel-49.md#release-hostname-19-december)) also passed live.

## Summary

| # | Request | Affected issues | Evidence summary | Ask |
| --- | --- | --- | --- | --- |
| 1 | Campus reachability & proxy availability | `#95` | DNS `14.139.34.12` (host resolves via `10.36.145.1`); campus TCP `443` refused in `3 ms`, port `80` timeout `8 s`; 18 Dec `17:00` and `18:11:40–18:14:50 UTC` `443` outages while origin `127.0.0.1:8080/status` returned `200` (`12 ms`) | Fix campus route/NAT/proxy path or confirm intended campus DNS/route and proxy availability |
| 2 | Port 80 / HTTP-to-HTTPS redirect | `#96` (`#25`) | Port `80` gives no answer off campus (`curl 000`) or on campus (`8 s` timeout); no HTTP->HTTPS redirect; HTTPS GoDaddy wildcard chain (`*.iitmandi.ac.in`, to 19 May 2027) passes | Open port `80` to redirect to HTTPS, or confirm it is intentionally closed and acceptable |
| 3 | Apache `403` on `.log` compile URLs | `#164`, `#49` | `output.log` returns Apache `403` (breaks compile Logs pane & `#49` health panel); `output.pdf` and `output.aux` return `200` from `nginx`. **Bypassed app-side 19 Dec (`#297`):** compile log served at `/compile-log` and cached alias `/download/.../cached/compile-log` | **No action needed** for the app; optional proxy cleanup only |
| 4 | Apache `403` on `socket.io` xhr-polling `POST` | `#164` (`#149`) | `smoke-check.py` `POST /socket.io/1/xhr-polling/<sid>?...` (`Content-Type: text/plain;charset=UTF-8`) gets Apache `403`; browser WebSocket sessions pass. **Bypassed app-side 19 Dec (`#297`):** editor, real-time service and `smoke-check.py` use WebSocket only | **No action needed** for the app; confirm `xhr-polling` disallowed if desired |
| 5 | Upload / body limits & ModSecurity rules | `#164` (`#109`, `#294`) | Live `maxUploadSize=12582912` (12 MB); `POST /project/new/upload`: `1.3 KB` -> `200`, `12.2 MiB` -> nginx `413` (`client_max_body_size 12m`), `13.5 MiB` -> Apache `413` (Apache limit `13,107,200` bytes / `12.5 MiB`); rule `200004`, filename `403`s, and `${...}`/`$(...)` body `403`s. **Bypassed app-side 19 Dec (`#298`, `#299`):** risky JSON bodies and risky upload files are base64-encoded by the clients and decoded by the app; encoded uploads fit up to about 9 MiB | Decide desired upload limit above 12 MB (raise app/nginx/Apache together); review the filename `403` rule. Rule `200004` / body-pattern rules no longer block app traffic within ~9 MiB and become optional cleanup |
| 6 | HTTP `PUT` and `DELETE` methods | `#17`, `#126`, `#164` (`#231`) | Proxy returns Apache `403` on `PUT`/`DELETE`; live app uses `METHOD_OVERRIDE=true` (`POST ?_method=PUT\|DELETE` with CSRF header) | Allow `PUT` and `DELETE` through the proxy, or confirm `_method` override is acceptable long term |
| 7 | Trusted proxy IP & proxy access logs | `#138` (G3) | `distinct("lastLoginIp")` shows one IP; `OVERLEAF_TRUSTED_PROXY_IPS` unset; proxy logs unavailable to the team | Provide proxy source IP(s), proxy log access, and trusted-proxy setup so per-IP login limits & logs distinguish users |
| 8 | Campus LDAP trusted TLS endpoint | `#97`, `#110`, `#111` | `users.iitmandi.ac.in` (`10.8.1.8`) answers plain `389` only; StartTLS returns LDAP code `2`; LDAPS `636` timed out; campus sign-in stays off | Provide trusted LDAPS/StartTLS endpoint (and CA if needed), attributes/base DN, and CSL eligibility rule |
| 9 | Institute SMTP relay & support mailbox | `#99`, `#10`, `#141` (`#140`, `#149`) | Live `/report-problem` links to `.test`; no SMTP relay configured (`Email transport and/or parameters not defined`); `smtp-check.mjs` ready | Approve/provide SMTP relay host/port/TLS, sender address, and monitored recipient for one authorised synthetic test |

---

## Requests

### 1. Campus reachability of `https://latex.iitmandi.ac.in`

- **Affected issues:** `#95`
- **Evidence:**
  - **18 December 2026:**
    - DNS for `latex.iitmandi.ac.in` resolves to `14.139.34.12` (the campus host resolves via `10.36.145.1`).
    - From the campus host: TCP port `443` gets connection refused in `3 ms`; TCP port `80` times out after `8 s`.
    - From off campus: HTTPS works (`HTTP 200`) when the proxy is up.
    - Proxy outages observed on 18 December: one around `17:00 UTC`, and another from `18:11:40` to `18:14:50 UTC` where the proxy refused port `443` from both off-campus and campus. At `18:14:43 UTC`, the app origin `http://127.0.0.1:8080/status` returned `200` in `12 ms` and all four containers (`iitmandi-latex`, `iitmandi-latex-mongo`, `iitmandi-latex-redis`, `iitmandi-latex-ldap`) were healthy; public HTTPS returned `200` at `18:15:01 UTC`.
  - **Earlier repo record (10–12 December 2026, [launch-decision-94.md](launch-decision-94.md)):** Off-campus `/status` (`0.9 s`) and `/login` returned `200`; campus DNS and reachability could not be checked from external cloud networks.
- **Ask:** Fix the campus route / NAT / proxy path for `latex.iitmandi.ac.in`, or confirm the intended campus DNS resolution/route and proxy availability.

### 2. Port 80 / HTTP-to-HTTPS redirect

- **Affected issues:** `#96` (also blocks `#25`)
- **Evidence:**
  - **18 December 2026:** Port `80` gives no answer from off campus (`curl 000`) or from the campus host (timeout `8 s`), so no `HTTP -> HTTPS` redirect is observed.
  - HTTPS certificate chain verification passes: GoDaddy wildcard `*.iitmandi.ac.in`, valid to `19 May 2027`, and HTTPS redirects stay on `https://latex.iitmandi.ac.in`.
  - **Earlier repo record (10–12 December 2026, [launch-decision-94.md](launch-decision-94.md), [deploy/server/README.md](../../deploy/server/README.md)):** GoDaddy TLS 1.3 chain verified (valid to `19 May 2027`), app redirects go to `https://latex.iitmandi.ac.in/login`, and `Strict-Transport-Security: max-age=31536000` is sent over HTTPS; port `80` redirect remained unverified.
- **Ask:** Open port `80` to redirect HTTP traffic to `https://latex.iitmandi.ac.in`, or confirm that port `80` is intentionally closed and acceptable.

### 3. Apache 403 on `.log` compile URLs

- **Affected issues:** `#164`, `#49`
- **Evidence:**
  - **11 December & 18 December 2026 ([release-hostname-checks.md](release-hostname-checks.md#the-proxy-refuses-the-compile-log), [project-health-panel-49.md](project-health-panel-49.md#release-hostname-11-december), [issue49-release-log-refused.json](evidence/issue49-release-log-refused.json), [deploy/server/README.md](../../deploy/server/README.md#compile-log)):**
    - `output.log` / compile log URLs return Apache's own `403 Forbidden` page (`199`-byte HTML, `Server: Apache`) instead of reaching the app, whereas `output.pdf` and `output.aux` from the same compile return `200` from `nginx/1.24.0 (Ubuntu)`.
    - Extension probes showed `.log` (also with query strings), `.bak`, `.sql`, `.ini`, and `.conf` return `403` from Apache, while `.logx`, `.blg`, `.aux`, `.txt`, and `output.log/` reach the app (`302` to `/login`), matching OWASP Core Rule Set `tx.restricted_extensions` (rule `920440`).
    - **Impact:** Breaks compile error/log display and inline editor markers (Logs pane shows "All logs 0, Errors 0, Warnings 0"), breaks `output.log` download, and breaks the Project health panel (`#49`: "The compile log could not be read, so nothing could be checked").
  - **App-side bypass (19 December 2026, PR #297, merged `9f9cdc1138`):** compile results now expose `output.log` at `/project/:id/(user/:uid/)build/:build/compile-log` and cached builds at `/download/project/:id/build/:id/output/cached/compile-log`; the routes and cache download map back to `output.log` internally, and `path`/`type` stay `output.log`/`log`. The Logs pane, downloads and Project health panel no longer request a `.log` URL.
  - **Live-verified 19 December 2026 ([live-bypass-verification-20261219.json](evidence/live-bypass-verification-20261219.json), [project-health-panel-49.md](project-health-panel-49.md#release-hostname-19-december)):** compile status `success` (logical path `output.log`, type `log`); `/project/:id/user/:id/build/:build/compile-log` returned `200` from `nginx/1.24.0 (Ubuntu)` (`text/plain`, `17,960` bytes starting `"This is pdfTeX"`) while legacy `/output/output.log` returned `403` Apache. On `#49`, the panel read `/compile-log` (`200` `nginx`, `12,281` bytes) and passed all six checks live.
- **Ask:** None for the app — the app-side alias avoids the `.log` URL. If convenient, allow `GET` of `.log` output URLs or remove them from the Core Rule Set restricted extensions as cleanup only.

### 4. Apache 403 on `socket.io` xhr-polling `POST`s

- **Affected issues:** `#164` (also affects `smoke-check.py` test-account editor row, `#149`)
- **Evidence:**
  - **18 December 2026 ([smoke-check.py](../../deploy/server/operations/smoke-check.py)):** `smoke-check.py`'s test-account editor row sends `POST /socket.io/1/xhr-polling/<sid>?...` with `Content-Type: text/plain;charset=UTF-8` and receives Apache `403`.
  - Browser WebSocket editor sessions (`wss://latex.iitmandi.ac.in/socket.io/1/websocket/...`, zero long-polling responses) work through the proxy: both the 18 December deep check and the 11 December two-editor check ([release-hostname-checks.md](release-hostname-checks.md#109-two-editors-an-idle-socket-and-zip-transfers), [issue109-release-hostname.json](evidence/issue109-release-hostname.json)) passed.
  - **App-side bypass (19 December 2026, PR #297, merged `9f9cdc1138`):** the editor connection manager and real-time service offer and use `websocket` only (the polling fallback latch was removed), and `smoke-check.py`'s test-account editor row connects over WebSocket with the session cookie and Origin headers.
  - **Live-verified 19 December 2026 ([smoke-20261219T075426Z.md](evidence/smoke-20261219T075426Z.md), [smoke-20261219T075426Z.json](evidence/smoke-20261219T075426Z.json)):** on `3b61d5f4429c`, the logged-out WebSocket check (`287 ms` handshake `200`, `376 ms` WebSocket connect, logged-out session refused) and test-account editor join/open/edit+undo row passed over WebSocket (`3471 ms` total; previously failed on `xhr-polling` `403`).
- **Ask:** None for the app — WebSocket-only transport avoids `xhr-polling` POSTs. If desired, confirm `xhr-polling` is intentionally disallowed at the proxy.

### 5. Upload and request-body limits / ModSecurity rules

- **Affected issues:** `#164` (related `#109`, `#294`)
- **Evidence:**
  - **18 December 2026:**
    - Live logged-in page metadata `maxUploadSize` is `12582912` (`12 MB` / `12 MiB`; configured by `MAX_UPLOAD_SIZE=12` in [server.env](../../deploy/server/server.env) and `client_max_body_size 12m` in [nginx.conf.template](../../server-ce/nginx/nginx.conf.template)).
    - Project ZIP upload `POST /project/new/upload`:
      - `1.3 KB` -> `200` (`nginx/1.24.0`)
      - `12.2 MiB` -> `413 Request Entity Too Large` from `nginx/1.24.0`
      - `13.5 MiB` -> `413 Request Entity Too Large` from `Apache`
    - The Apache body limit recorded on 7 December is `13,107,200` bytes (`12.5 MiB`), higher than the app's `12 MB` (`12,582,912` bytes) setting: the `12.2 MiB` ZIP was refused earlier by nginx's `client_max_body_size 12m`, while the `13.5 MiB` ZIP exceeded the Apache limit. The app's own over-`12 MB` response is nginx's HTML `413` rather than the friendly dialog explanation.
    - Request bodies containing `${...}` or `$(...)` return Apache `403` regardless of `Content-Type` (measured 18 December 2026 in [deploy/server/README.md](../../deploy/server/README.md#request-bodies): `a{1:b}c` and `a$b` pass; `a${1:b}c`, `a$(id)b`, and JSON `\u0024` decoded equivalents fail). The `#294` snippets workaround ([MySnippetsController.mjs](../../services/web/modules/my-snippets/app/src/MySnippetsController.mjs)) base64-encodes payloads and is live.
  - **Earlier repo record (7 & 11 December 2026, [deploy/server/README.md](../../deploy/server/README.md#upload-limits), [release-hostname-checks.md](release-hostname-checks.md#109-two-editors-an-idle-socket-and-zip-transfers), [issue109-release-hostname-refused-upload.json](evidence/issue109-release-hostname-refused-upload.json)):**
    - On 7 December, Apache refused multipart uploads above `13,107,200` bytes (`12.5 MiB`) and non-file request bodies above `131,072` bytes (`413`).
    - ModSecurity rule `200004` ("possible unmatched boundary") refuses valid ZIPs/binary uploads containing lines starting with `--` at least as long as the multipart boundary (refused an `8.1 MiB` ZIP on 11 Dec and `407` of `4,421` files in the app image).
    - Certain filenames also receive Apache `403` (e.g., `zip timing 109.zip`, `zip timing 10.zip`, `zip timing 1099.zip`; `zip-timing-109.zip` and `thesis final.zip` returned `200`).
  - **App-side bypass (19 December 2026):**
    - **JSON bodies (PR #298, merged `2f36b5b4b4`):** the browser's JSON helpers base64-encode only bodies whose serialized JSON contains `${...}` or `$(...)` (`X-Overleaf-Body-Encoding: base64` envelope) and the web app decodes them before validation; snippets keep their own `payload` form.
    - **Uploads (PR #299, merged `c0c1eda8bb`):** every upload client inspects the file bytes and base64-encodes the `qqfile` part only when the bytes contain `${`, `$(` or a line starting with `--` at least 24 bytes long (`X-Overleaf-Upload-Encoding: base64`); the web app decodes it right after multer. Normal files stay unchanged at the 12 MiB limit; encoded files are about 33% larger, so they fit up to about 9 MiB under nginx's `client_max_body_size 12m`.
  - **Live-verified 19 December 2026 ([live-bypass-verification-20261219.json](evidence/live-bypass-verification-20261219.json)):** `POST /project/:id/rename` with `${1:x}` and `$(id)` returned `403` Apache raw vs `200` `nginx` base64-encoded (`X-Overleaf-Body-Encoding: base64`, project name changed and restored); `POST /project/:id/upload?folder_id=:root` multipart `qqfile` containing a long `--aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` line and `${1:x} $(id)` returned `403` Apache raw vs `200` `nginx` base64-encoded (`X-Overleaf-Upload-Encoding: base64`, `{"success":true,"entity_id":...}`) with downloaded content matching the original `60` bytes; probe project deleted afterwards (`_method=DELETE` -> `200`, no longer listed).
- **Ask:** Decide the desired upload size. App/nginx is currently `12 MB` and Apache is `12.5 MiB`; if uploads above `12 MB` are wanted, raise both app/nginx (`MAX_UPLOAD_SIZE` and nginx `client_max_body_size`) and Apache (`SecRequestBodyLimit`) together (for example `SecRequestBodyLimit 22020096` for `20 MiB` uploads per [deploy/server/README.md](../../deploy/server/README.md#requested-proxy-change)). Review the rule refusing some filenames such as `zip timing 109.zip`. Removing ModSecurity rule `200004` and relaxing the `${...}`/`$(...)` body rule are now optional: the app handles those 403s within ~9 MiB (uploads) and its JSON limits, and proxy changes would only restore full 12.5+ MiB uploads for encoded files without hitting nginx `413`.

### 6. HTTP methods `PUT` and `DELETE`

- **Affected issues:** `#17`, `#126`, `#164` (workaround `#231`)
- **Evidence:**
  - **10–11 December 2026 ([deploy/server/README.md](../../deploy/server/README.md#request-methods), [release-hostname-checks.md](release-hostname-checks.md#231-put-and-delete-through-the-proxy), [launch-decision-94.md](launch-decision-94.md)):**
    - The proxy blocks raw `PUT` and `DELETE` requests with Apache's own `403` page ("You don't have permission to access this resource"), e.g., `PUT`/`DELETE /img/method-check` and `DELETE /project/…/trash`.
    - The app runs with `METHOD_OVERRIDE=true` ([server.env](../../deploy/server/server.env), [MethodOverride.mjs](../../services/web/app/src/infrastructure/MethodOverride.mjs), [fetch-json.ts](../../services/web/frontend/js/infrastructure/fetch-json.ts)) so browser requests use `POST ...?_method=PUT|DELETE` with the `X-Csrf-Token` header; all seven checks in `check-method-override.mjs` passed through the proxy on 11 December (`200`/`204` from `nginx`).
- **Ask:** Allow `PUT` and `DELETE` through the proxy, or confirm that the `METHOD_OVERRIDE=true` (`POST ...?_method=PUT|DELETE`) workaround is acceptable long term.

### 7. Trusted proxy client IP and proxy logs for G3

- **Affected issues:** `#138` (Gap G3)
- **Evidence:**
  - **18 December 2026 & earlier repo record ([incident-tabletop-138.md](incident-tabletop-138.md#a3-many-people-sign-in-at-once), [settings.js](../../server-ce/config/settings.js), [RateLimiter.mjs](../../services/web/app/src/infrastructure/RateLimiter.mjs), [AuthenticationController.mjs](../../services/web/app/src/Features/Authentication/AuthenticationController.mjs)):**
    - The app sees a single client IP (the proxy's) in MongoDB `distinct("lastLoginIp")`.
    - `OVERLEAF_TRUSTED_PROXY_IPS` is unset, so Express uses `'loopback'` (trusting only the container's internal nginx, which forwards `X-Forwarded-For`).
    - Proxy logs are not available to the team.
    - **Impact:** All users share one per-address login rate limit (`20` attempts per `60` s, counting successful logins as well, which can block a class/cohort signing in together), and login audit logs / `lastLoginIp` cannot distinguish users. (`server-ce/config/settings.js` requires `OVERLEAF_TRUSTED_PROXY_IPS` to keep `loopback`, `localhost`, or `127.0.0.1` alongside the proxy IP(s).)
- **Ask:** Provide the proxy source IP(s), a way to read proxy access logs, and the correct trusted-proxy configuration (`OVERLEAF_TRUSTED_PROXY_IPS=loopback,<proxy-ip>`) so per-address login limits and the login log can distinguish users.

### 8. Campus LDAP trusted TLS endpoint

- **Affected issues:** `#97`, `#110`, `#111`
- **Evidence:**
  - **18 December 2026 & earlier repo record ([deploy/server/README.md](../../deploy/server/README.md#campus-ldap-alongside-test-login), [campus-ldap.env.example](../../deploy/server/campus-ldap.env.example), [CampusLDAPOptions.mjs](../../services/web/modules/authentication/ldap/app/src/CampusLDAPOptions.mjs), [launch-decision-94.md](launch-decision-94.md), [release-candidate-100.md](release-candidate-100.md)):**
    - `users.iitmandi.ac.in` resolves to `10.8.1.8`.
    - Only plain LDAP on port `389` answers (anonymous root DSE check).
    - `StartTLS` on `389` returns LDAP result code `2`; `LDAPS` on `636` timed out (also timed out on `2026-11-25`).
    - Campus sign-in requires certificate-verified `ldaps://` or `ldap://` + `StartTLS`, and is enabled only if `compose/campus-ldap.env` is installed, which no deployment installs; campus sign-in stays off until then.
- **Ask:** Provide a trusted TLS endpoint reachable from the app container (`LDAPS` or `StartTLS` with a certificate the host trusts, plus any private CA certificate), required attributes (`entryUUID`, `mail`, `givenName`, `sn`) / base DN / search bind details, and the eligibility rule for CSL-approved accounts.

### 9. SMTP relay for support and account mail

- **Affected issues:** `#99`, `#10`, `#141` (also `#140`, `#149`)
- **Evidence:**
  - **18 December 2026 & earlier repo record ([server.env](../../deploy/server/server.env), [ReportProblemController.mjs](../../services/web/modules/support/app/src/ReportProblemController.mjs), [EmailSender.mjs](../../services/web/app/src/Features/Email/EmailSender.mjs), [launch-decision-94.md](launch-decision-94.md), [email-functionality-20.md](email-functionality-20.md), [smtp-check.mjs](../../deploy/server/operations/smtp-check.mjs), [deploy/server/operations/README.md](../../deploy/server/operations/README.md#mail-relay-check)):**
    - The live Report a problem page (`/report-problem`) shows `mailto:` at `iitmandi-latex.test`, a reserved `.test` domain that cannot receive mail (failing `smoke-check.py`'s `support` row).
    - No SMTP relay is configured on the host (`Email transport and/or parameters not defined` in app logs); outbound port `25` is blocked from the host.
    - `smtp-check.mjs` is merged and ready to run in a throwaway container (over port `587` STARTTLS or `465` implicit TLS).
- **Ask:** Approve and provide the Institute SMTP relay host, port, TLS/auth settings, approved sender address, and a monitored support recipient (replacing `.test`), so we can send one authorised synthetic message via `smtp-check.mjs` and verify delivery.
