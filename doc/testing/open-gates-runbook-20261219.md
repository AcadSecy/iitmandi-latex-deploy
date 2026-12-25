# Open launch gates runbook (as of 19 December 2026)

On-call checklist to close or explicitly scope every open launch gate assigned to TayalAditya before the 20 December 2026 submission target.
Based on `public/staging`: `a09cae82185230f65a3ca9b36b016625afee8645` (PRs #295–#302 merged; live site reports `a09cae821852`; 19 Dec smoke/panel/bypass verification ran on `3b61d5f4429c9d4b215265bbe7bce6023533f668` and residual bypass verification on `a09cae821852`; earlier 18 Dec verification ran on `6fb4413d1920be214503c86d3610b9083de18c5b`, digest `sha256:9087f2a800e6bb4131dbb79d6bf611b7da1b40b6ccf4c510a164deda58bea281`, and `c70eae02360b94419d1afc4ca0e1bc48ab7c579f`).

## Live host baseline (18 December 2026)

| Area | Verified state on 18 December 2026 |
| --- | --- |
| Build & pilots (`#100`, `#295`, `#91`) | Live site reported `c70eae02360b94419d1afc4ca0e1bc48ab7c579f` at 21:14 UTC (`#295` prepared Markdown/HTML 404 recovery). `CONVERSION_PILOT_ENABLED` unset (`#295` gated by `Settings.enablePandocConversions`). |
| Capacity & health (`#117`, `#118`, `#23`) | Host override active: `100`/`200` editors, `8` compile slots, `500` MB storage, `15%` reserve, `2` paused (`deploy/server/server.env` still has `15`/`25`, `4`, `50`). Disk `2.8%` used (`~3,403–3,405 GiB` free), mem `~97%`, backup age `19.4–20.4 h`, `7` snapshots, `off_host_backup: false`, `alerts: []`. |
| Deploy & alerts (`#119`, `#23`) | Deploy interruption measured `41 s` (`17:13:27 UTC` Recreate -> `17:14:08 UTC` live); deploy window undecided. `monitor.py` installed; no `/srv/iitmandi-latex/operations/alert.env`, destination or responder. |
| Proxy & mail (`#164`, `#49`, `#99`) | On 18 Dec: `maxUploadSize` `12582912` (`12` MB); `12.2 MiB` ZIP -> nginx `413` (`client_max_body_size 12m`); `13.5 MiB` ZIP -> Apache `413` (recorded Apache limit `13,107,200` bytes / `12.5 MiB`, above the app `12 MB`); `.log` & `xhr-polling` POST -> Apache `403` (WebSocket works); rule `200004` blocks some valid ZIPs; `${...}`/`$(...)` request bodies -> Apache `403` (rule not identified); PUT/DELETE need `?_method=PUT` or `?_method=DELETE` with CSRF. Mailbox still `iitmandi-latex.test`; no SMTP relay/sender/recipient. **19 Dec:** app-side bypasses live-verified on `3b61d5f4429c` and `a09cae821852` — `.log` (`/compile-log`), `xhr-polling` (WebSocket only), risky JSON bodies, risky uploads, encoded upload metadata/filenames (`200` nginx vs raw `403` Apache), chunked >6 MiB uploads up to `MAX_UPLOAD_SIZE=50` MiB (20 MiB SHA-256 matched), per-email login limiter (`20`×`200` then `429` for one email, `200` for another), and `#49` panel passed all six checks; mailbox still `.test` (`#99`). |
| Hostname & LDAP (`#95`, `#96`, `#97`) | `latex.iitmandi.ac.in` (`14.139.34.12`): from the campus host `443` refused (`3 ms`), `80` timed out (`8 s`); off-campus HTTPS `200` when up; proxy outage `18:11:40–18:14:50 UTC` (origin `200` at `18:14:43`, recovered `18:15:01`). `users.iitmandi.ac.in` (`10.8.1.8`): plain LDAP `389` only (StartTLS code `2`, LDAPS `636` timeout); campus provider off (`campus-ldap.env` absent). |
| Admin & smoke (`#98`, `#149`) | `#98` path A rehearsed live (`create-user.mjs --admin`, `/admin` `200`, deleted via `POST /admin/user/<id>/delete`, login refused). `#149` checks ran on `6fb4413d19` (off-campus fails `xhr-polling` `403` + `.test` support; browser deep check passed). Post-deployment off-campus smoke on `c70eae02360b` at 21:19:49–21:19:58 UTC passed public status, logged-out WebSocket, compile+PDF and release version; editor and support rows still fail on `#164` and `#99`. Host-side timed smoke with digest still to capture. **19 Dec:** off-campus smoke `smoke-20261219T075426Z` on `3b61d5f4429c` passed public, logged-out WebSocket, test-account WebSocket editor (`3471 ms`), compile+PDF and release rows; only `support` failed (exit `16`, `#99`). Host-side `--origin`/digest run still pending VPN/SSH. |

**App-side proxy bypasses merged on 19 December 2026 (staging):** PR #297 (`9f9cdc1138`, staging deploy CI run 50409750579) exposes the compile log at a non-`.log` `/compile-log` route and switches the editor, real-time service and `smoke-check.py` to WebSocket only; PR #298 (`2f36b5b4b4`, staging deploy CI run 50412736295) base64-encodes risky JSON request bodies and decodes them in the web app; PR #299 (`c0c1eda8bb`, staging deploy CI run 50421059075) base64-encodes risky upload files (containing `${...}`, `$(...)` or a long `--` line) and decodes them after multer; PR #302 (`a09cae82185230f65a3ca9b36b016625afee8645`, PR CI run 50472129783, staging deploy CI run 50473368534) base64-encodes upload metadata/filenames (`X-Overleaf-Upload-Metadata-Encoding: base64`), stages >6 MiB uploads as base64 chunks via `POST /upload-chunk` up to `MAX_UPLOAD_SIZE=50` MiB, and keys login/captcha rate limits by email (`OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL=true`). Live smoke/panel verification through `https://latex.iitmandi.ac.in` completed on 19 December against `3b61d5f4429c` (PR #300 `3b61d5f442`, staging deploy CI run 50423695754) and residual bypass verification against `a09cae821852` (see [Live verification on 19 December 2026](#live-verification-on-19-december-2026)). The DCS asks for `.log` URLs, `xhr-polling`, rule `200004`, `${...}`/`$(...)` bodies, filename `403` rules and uploads above 12 MB are no longer needed for the app paths; proxy/network reachability, trusted proxy IP/logs (audit), LDAP TLS and SMTP remain with DCS.

## Live verification on 19 December 2026

Verified on 19 December 2026 against `https://latex.iitmandi.ac.in` running `public/staging` commit `3b61d5f4429c9d4b215265bbe7bce6023533f668` (PRs #297–#300; staging deploy CI runs `50409750579`, `50412736295`, `50421059075`, `50423695754` all passed) using the test account over public HTTPS:

- **Public smoke ([`smoke-20261219T075426Z.md`](evidence/smoke-20261219T075426Z.md), [`.json`](evidence/smoke-20261219T075426Z.json); 13:24:26–13:24:35 IST / 07:54:26–07:54:35 UTC):** exit `16`, failing only on `support` (`#99`, `.test` mailbox, page `200` in `305 ms`). All other public rows passed: `public` status (`200`, `"web is alive (web)"`, `283 ms`, cert valid until `2027-05-19`), logged-out WebSocket (`287 ms` handshake `200`, `376 ms` WebSocket connect, logged-out session refused), test-account editor join/open/edit+undo over WebSocket (`3471 ms` total, previously failed on `xhr-polling` `403`), compile+PDF (`3096 ms`, `216 KB` downloaded in `809 ms`), and release (`3b61d5f4429c`).
- **Authenticated proxy-bypass verification ([`live-bypass-verification-20261219.json`](evidence/live-bypass-verification-20261219.json)):** compile-log alias `/project/:id/user/:id/build/:build/compile-log` returned `200` `nginx/1.24.0 (Ubuntu)` (`text/plain`, `17,960` bytes starting `"This is pdfTeX"`, compile `success`, logical path `output.log`, type `log`) while legacy `/output/output.log` returned `403` Apache; `POST /project/:id/rename` with `${1:x}` and `$(id)` returned `403` Apache raw vs `200` `nginx` base64-encoded (`X-Overleaf-Body-Encoding: base64`, project name changed and restored); `POST /project/:id/upload?folder_id=:root` multipart `qqfile` containing a long `--aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` line and `${1:x} $(id)` returned `403` Apache raw vs `200` `nginx` base64-encoded (`X-Overleaf-Upload-Encoding: base64`, `{"success":true,"entity_id":...}`) with downloaded bytes matching the original `60` bytes; probe project deleted afterwards (`_method=DELETE` -> `200`, no longer listed).
- **Project health panel (`#49`) live repeat ([`project-health-panel-49.md`](project-health-panel-49.md#release-hostname-19-december)):** all six checks passed in headless Chromium using a fresh `fixtures/project-health-49` ZIP (without `main-biblatex.tex`); the panel read `/compile-log` (`200` `nginx`, `12,281` bytes; legacy `.log` `403` Apache unchanged), reached `"Checked the whole log of the last compile."`, and listed all five planted issues; project deleted afterwards (`200`, no longer listed).
- **Scope note:** host-side `--origin` and `--expect-digest` smoke rows were not captured because VPN/SSH was unavailable; public HTTPS works and intermittently times out (retry).
- **Residual proxy bypasses on `a09cae821852` ([`live-proxy-residual-bypass-20261219.json`](evidence/live-proxy-residual-bypass-20261219.json), 11:17–11:21 UTC; PR #302, PR CI run 50472129783, staging deploy CI run 50473368534):** raw filenames `zip raw-probe.bin` / `a; ls.bin` returned `403` Apache while base64-encoded metadata/filename uploads returned `200` `nginx` (`success:true`, downloaded content matched); encoded metadata + risky body (`61` bytes containing `${1:caption}` and a long `--` line, `relativePath='zip folder'`) returned `200` `nginx` with matching download; a `20 MiB` file uploaded as four encoded chunks (`6, 6, 6, 2` MiB raw -> `8,388,608` bytes each for the first three) returned `200` `nginx` on every chunk and finalize, and the downloaded `20,971,520` bytes SHA-256 matched; raw JSON rename with `Probe; ls` returned `403` Apache vs `200` `nginx` encoded (renamed and restored); login limiter 21 requests for email A returned `20`×`200` then `429` while email B returned `200` (per-email bucket); probe project deleted (`200`, no longer listed). Transient public HTTPS connectivity blips occurred during the run (~11:18–11:20 UTC; chunk 0 succeeded on retry at 11:20:40 UTC).

## Execution order before 20 December

1. **Immediate host read-only & smoke (Aditya, ~20 min):** Capture deployed `3b61d5f4` digest (`#94`/`#100`), run `compare-profile.py` (`#25`), run G3 IP query (`#138`), check `du -sh` (`#163`), and run the host-side timed `#149` smoke on `3b61d5f4` (off-campus smoke `smoke-20261219T075426Z` already passed on 19 Dec except `support` `#99`).
2. **Campus/mobile probes & 60-min tabletop (Aditya, Aryan, Ayush):** Run `#95`/`#96` from campus + mobile, complete `#138` tabletop, name `#23`/`#118` responder + sink and `#98` second admin, and decide `#119` window, `#117` scope, and `#94` exclusions.
3. **Announced maintenance window (Aditya):** Run `#22` load test (`15` then `50` users from campus) and, if scheduled, `#159` Redis restart (+ `#137` `/admin/capacity` stale check), `#113` rollback rehearsal, and pilot test (`#91`/`#143`/`#144`/`#295`).
4. **Escalate external blockers today:** DCS (`#164` proxy rules, `#99`/`#10`/`#140` SMTP + support mailbox, `#95`/`#96` port 80/443 & proxy outage, `#138` G3 proxy IP, `#97` deferral/LDAPS), `root` (`#98` `/etc/sudoers.d`, `#118` ZFS reservation & 8 GiB tarballs, `#119` timer unit, `#157` host reboot), backup owner/CSL (`#24`/`#115` off-host store, `#114` second host).

Gates with **no script in repo yet**: `#21`, `#24`/`#115`, `#94` (decision record), `#95`/`#96`, `#98` (`sudoers.d` audit), `#113` (real-host automation), `#114` (real-host restore), `#118`, `#119` (window install), `#137` (live check), `#138`, `#159` (live Redis restart), `#164`, `#295` (live check).

---

## 1. Decision, acceptance, hostname & access

### `#21` — Launch readiness umbrella
- **State (18 Dec):** Parent tracker (`#94` holds go/no-go; `#25` holds host acceptance). Live site runs `c70eae02` with runtime limits active, disk `2.8%`, `off_host_backup: false`, `alerts: []`; launch stays held until "Before any launch" gates close or are scoped out in `#94`.
- **Next command/script:** **no script in repo yet** (close by finishing child gates below and signing `#94`).
- **Evidence to save:** Child gate links and completed `## Decision` table from [`launch-decision-94.md`](launch-decision-94.md) posted on `#21`.
- **Dependency:** Aditya, Aryan, Ayush, plus DCS, `root`, backup owner and CSL for external blockers.

### `#94` — Launch decision (`go` / `reduced scope` / `hold`) & `#100` candidate record
- **State (18 Dec):** [`launch-decision-94.md`](launch-decision-94.md) keeps the 12 Dec `f9143f0` record and now has the 18 Dec **hold** status section for `c70eae02360b94419d1afc4ca0e1bc48ab7c579f`; `## Decision` sign-off remains blank. [`release-candidate-100.md`](release-candidate-100.md) predates `c70eae02` (host digest not yet recorded for `c70eae02`).
- **Next command/script:** **no script in repo yet** for recording the decision. Capture `#100` commit/digest on host as the deploy user, then fill `## Decision` in `launch-decision-94.md`:
  ```sh
  cat /srv/iitmandi-latex/deploy/deployed-commit && grep ^LATEX_IMAGE= /srv/iitmandi-latex/compose/.env && docker inspect -f '{{.Image}}' iitmandi-latex
  docker image inspect --format '{{.Id}} {{index .RepoDigests 0}} {{index .Config.Labels "com.overleaf.ce.revision"}} {{index .Config.Labels "org.iitmandi.compile-image"}}' ghcr.io/acadsecy/iitmandi-latex-server:c70eae02360b94419d1afc4ca0e1bc48ab7c579f
  docker image inspect --format '{{.Id}} {{.RepoDigests}}' iitmandi/texlive-pi:2026.1
  ```
- **Evidence to save:** Updated [`release-candidate-100.md`](release-candidate-100.md) and [`launch-decision-94.md`](launch-decision-94.md) `## Decision` table (IST time, decision, commit + digest, scope, named exclusions + rationale, `#149` smoke link/time, three sign-offs).
- **Dependency:** Aditya, Aryan, Ayush (before 20 Dec target) plus `#100`/`#149`/`#138`.

### `#25` — Institute deployment acceptance
- **State (18 Dec):** Host pulls GitHub/`ghcr.io` (`c70eae02` live), capacity override active, `#98` path A rehearsed. Left: mail (`#99`), campus/mobile redirect (`#95`/`#96`), second admin + `sudoers` (`#98`), profile diff, and host-side `#149` smoke with digest on `c70eae02` (off-campus smoke already passed).
- **Next command/script:** Run [`compare-profile.py`](../../deploy/server/operations/compare-profile.py) from a `c70eae02` checkout as the deploy user (per [`deploy/server/operations/README.md`](../../deploy/server/operations/README.md)), plus [`deploy/pi/smoke-test.py`](../../deploy/pi/smoke-test.py) if needed:
  ```sh
  work=$(mktemp -d) && git -C "$work" init -q && git -C "$work" fetch -q --depth 1 https://github.com/AcadSecy/iitmandi-latex-deploy.git "$(cat /srv/iitmandi-latex/deploy/deployed-commit)" && git -C "$work" checkout -q FETCH_HEAD
  python3 "$work/deploy/server/operations/compare-profile.py" --json --strict; rm -rf "$work"
  ```
- **Evidence to save:** Redacted `compare-profile.py` JSON (`attention`, `notes`, modes, overridden keys; no secrets) and links to `#99`, `#96`, `#98`, `#149` on `#25`.
- **Dependency:** Aditya (the deploy user), DCS (`#95`/`#96`/`#99`/`#164`), `root` (`#98`).

### `#149` — Timed post-deployment smoke check
- **State (19 Dec):** First and second timed checks ran on `6fb4413d19` (off-campus fails `xhr-polling` POST `403` `#164` and `support` `.test` `#99`; browser deep check passed). Post-deployment off-campus smoke on `c70eae02` at 21:19:49–21:19:58 UTC passed public status (`200`, `258 ms`), logged-out WebSocket, compile+PDF (`2802 ms`, `216 KB`) and release version `c70eae02360b`; editor and support still failed as above. PR #297 (`9f9cdc1138`) switched `smoke-check.py`'s editor row to WebSocket, and the 19 Dec public HTTPS smoke check (`smoke-20261219T075426Z`, 13:24:26–13:24:35 IST / 07:54:26–07:54:35 UTC) on `3b61d5f4429c` passed public status (`200`, `"web is alive (web)"`, `283 ms`, cert valid until `2027-05-19`), logged-out WebSocket (`287 ms` handshake `200`, `376 ms` WebSocket connect, logged-out session refused), test-account editor join/open/edit+undo over WebSocket (`3471 ms` total, opening `117`-line main doc at version `0`, edit+undo to version `2`), compile+PDF (`3096 ms`, `216 KB` in `809 ms`), and release (`3b61d5f4429c`), failing only on `support` (exit `16`, page `200` in `305 ms`, `.test` mailbox `#99`). `.log` and rule `200004`/body-pattern checks are bypassed app-side (#297–#299). The host-side timed run with `--origin` and `--expect-digest` remains because VPN/SSH was unavailable.
- **Next command/script:** On host as the deploy user (digest from `#100`; pass test account via `SMOKE_EMAIL`/`SMOKE_PASSWORD` env only):
  ```sh
  python3 /srv/iitmandi-latex/operations/smoke-check.py --public https://latex.iitmandi.ac.in --origin http://127.0.0.1:8080 \
    --container iitmandi-latex --state /srv/iitmandi-latex/deploy --expect-commit 3b61d5f4429c9d4b215265bbe7bce6023533f668 \
    --expect-digest <staging-repo-sha256-digest> --out /srv/iitmandi-latex/operations/smoke --label "post-bypass check after 3b61d5f442 rollout"
  ```
  Repeat later with `--label "second check after monitored period"`. (`support` bit `16` fails until `#99`; the editor row is WebSocket-only since #297.)
- **Evidence to save:** Public HTTPS record saved in [`evidence/smoke-20261219T075426Z.md`](evidence/smoke-20261219T075426Z.md) and [`.json`](evidence/smoke-20261219T075426Z.json); host-side run adds `/srv/iitmandi-latex/operations/smoke/smoke-<YYYYMMDDTHHMMSSZ>.json` and `.md` (`started_at`, `finished_at`, `exit_code`, `failed_layers`, per-row `status`/`elapsed_ms`/`evidence`, `commit`, `digest`, `served_version`, `mailbox_domain`, `certificate_expires`), posted to `#149` and `#94`.
- **Dependency:** Aditya (host run + repeat), DCS/mail admin (`#99`, `#164`).

### `#95` / `#96` — Public hostname DNS, TLS chain, and port 80 redirect
- **State (18 Dec):** `latex.iitmandi.ac.in` resolves to `14.139.34.12`; off-campus HTTPS `200` when proxy up (GoDaddy cert to 19 May 2027, TLS 1.3, HSTS `max-age=31536000`). On 18 Dec: `443` refused in `3 ms`, `80` timed out in `8 s`, proxy outage `18:11:40–18:14:50 UTC` (origin `200` `18:14:43`, recovered `18:15:01`). Left: campus & mobile `dig`, `/status`, port-80 redirect, and mobile browser open.
- **Next command/script:** **no script in repo yet**; run from both a **campus machine** and **mobile/home network**, plus open `https://latex.iitmandi.ac.in` on mobile:
  ```sh
  dig +short latex.iitmandi.ac.in && curl -sS -o /dev/null -w 'https %{http_code} %{time_total}s\n' https://latex.iitmandi.ac.in/status
  curl -sS -o /dev/null -w 'http %{http_code} -> %{redirect_url}\n' --max-time 10 http://latex.iitmandi.ac.in/login
  ```
- **Evidence to save:** Campus + mobile `dig`, HTTPS `/status`, port-80 redirect target (`https://latex.iitmandi.ac.in/login`) or timeout/refusal, mobile browser check, and DCS root cause for 18 Dec `443`/`80`/outage on `#95`/`#96`.
- **Dependency:** Aditya/Aryan/Ayush (campus + mobile checks) and **DCS** (port 80 redirect, `443` refusal, proxy stability).

### `#98` — First administrator, recovery path A, and shell access inventory
- **State (18 Dec):** Path A rehearsed live on 18 Dec (`create-user.mjs --admin`, activation URL, password set, `/admin` `200`, deleted via `POST /admin/user/<id>/delete`, login refused). Left: name a second real-person site admin, and `root` list `/etc/sudoers.d` + record SSH/shell holders (shared gap `#138` G6).
- **Next command/script:** **no script in repo yet** for `sudoers.d`/SSH audit (run `ls -la /etc/sudoers.d` as `root`); create named second admin via [`create-user.mjs`](../../services/web/modules/server-ce-scripts/scripts/create-user.mjs): `docker exec -w /overleaf/services/web iitmandi-latex node modules/server-ce-scripts/scripts/create-user.mjs --admin --email=<SECOND_ADMIN_EMAIL>`.
- **Evidence to save:** `ls -la /etc/sudoers.d` output, SSH/shell roster (the deploy user / `root`), and second admin `/admin` `200` confirmation on `#98` (no passwords/activation URLs).
- **Dependency:** `root` (`/etc/sudoers.d`), Aditya + Aryan/Ayush (name second admin & backup SSH holder).

### `#97` / `#110` / `#111` — Campus LDAP integration
- **State (18 Dec):** `#88` merged & CI-tested (`deploy/server/test-campus-ldap.mjs`, `deploy/server/campus-ldap-test/run.sh`); provider **off** (`compose/campus-ldap.env` absent; deferred in `launch-decision-94.md`). On 18 Dec, `users.iitmandi.ac.in` (`10.8.1.8`) still serves plain `389` only (StartTLS result code `2`, LDAPS `636` timeout).
- **Next command/script:** Local CI checks pass (`node --test deploy/server/test-campus-ldap.mjs`, `bash deploy/server/campus-ldap-test/run.sh <IMAGE>`). On host **only if DCS provides LDAPS/StartTLS + CA + bind DN**: install `compose/campus-ldap.env` from [`campus-ldap.env.example`](../../deploy/server/campus-ldap.env.example), recreate `sharelatex`, and run `docker compose -f /srv/iitmandi-latex/compose/docker-compose.yml exec sharelatex grep -c 'error setting up passport in modules' /var/log/overleaf/web.log` (expect `0`).
- **Evidence to save:** Either deferral note in `#94` (glauth + local accounts only), or if enabled: `grep` count `0`, campus + local test login results, and `compare-profile.py` check.
- **Dependency:** **DCS** (LDAPS `636` or StartTLS `389`, CA cert, search bind credentials, test campus account); otherwise **Deferred**.

---

## 2. Proxy limits, project health & SMTP support

### `#164` — Institute Apache/ModSecurity proxy limits
- **State (19 Dec):** Confirmed live on 18 Dec: `maxUploadSize` `12582912` (`12` MB); `12.2 MiB` ZIP -> nginx `413` (`client_max_body_size 12m`); `13.5 MiB` ZIP -> Apache `413` (recorded Apache limit `13,107,200` bytes / `12.5 MiB`, above the app `12 MB`); `.log` & `xhr-polling` POST -> Apache `403` (WebSocket works); rule `200004` blocks some valid ZIPs; `${...}`/`$(...)` request bodies -> Apache `403` (rule not identified); PUT/DELETE need `?_method=PUT` or `?_method=DELETE` with CSRF. **App-side bypasses merged to `staging` and live-verified on 19 Dec:** on `3b61d5f4429c` ([`evidence/live-bypass-verification-20261219.json`](evidence/live-bypass-verification-20261219.json)): #297 (`9f9cdc1138`) compile-log `/compile-log` alias returned `200` `nginx/1.24.0 (Ubuntu)` (`text/plain`, `17,960` bytes starting `"This is pdfTeX"`) vs legacy `/output/output.log` `403` Apache, and WebSocket-only editor/real-time/smoke-check passed live; #298 (`2f36b5b4b4`) base64-encoded JSON rename (`${1:x}`, `$(id)`) returned `200` `nginx` (name changed and restored) vs raw `403` Apache; #299 (`c0c1eda8bb`) base64-encoded upload (long `--aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa` line and `${1:x} $(id)`) returned `200` `nginx` with downloaded content matching the original `60` bytes vs raw `403` Apache. On `a09cae821852` ([`evidence/live-proxy-residual-bypass-20261219.json`](evidence/live-proxy-residual-bypass-20261219.json)): #302 encoded upload metadata/filename returned `200` `nginx` (content matched) vs raw command/semicolon filenames `403` Apache; encoded metadata + risky body returned `200` with matching download; a `20 MiB` upload staged as four base64 chunks via `/upload-chunk` and finalized returned `200` `nginx` with downloaded SHA-256 matching; raw JSON rename `403` Apache vs `200` `nginx` encoded. Probe projects deleted afterwards (`200`). Remaining DCS-dependent items: `PUT`/`DELETE` confirmation and proxy availability; upload limit above 12 MB, filename `403` rules, rule `200004` and body patterns are now optional cleanup (app supports chunked uploads up to 50 MiB, encoded metadata, and encoded bodies).
- **Next command/script:** **no script in repo yet**; live post-bypass checks were completed on 19 Dec using the public test account ([`evidence/live-bypass-verification-20261219.json`](evidence/live-bypass-verification-20261219.json)). Keep the original proxy probes for when DCS changes limits:
  ```sh
  # original proxy probes (only if DCS changes limits)
  p=https://latex.iitmandi.ac.in/project/000000000000000000000000/build/0-0/output
  for f in output.log output.aux; do curl -sS -o /dev/null -w "$f %{http_code} %header{server}\n" "$p/$f"; done
  head -c 20967424 /dev/zero > /tmp/upload-check.bin && printf 'one\n--%080d\nthree\n' 0 > /tmp/upload-check.txt
  for f in /tmp/upload-check.bin /tmp/upload-check.txt; do curl -sS -o /dev/null -w '%{http_code} %header{server}\n' -F "qqfile=@$f" https://latex.iitmandi.ac.in/img/upload-limit-check; done
  ```
  If DCS grants `SecRequestBodyLimit 22020096`, raise `MAX_UPLOAD_SIZE=20` in `server.env` and `PROXY_REQUEST_LIMIT = 22020096` in [`test_uploadlimit.py`](../../deploy/server/test_uploadlimit.py).
- **Evidence to save:** Live post-bypass verification saved in [`evidence/live-bypass-verification-20261219.json`](evidence/live-bypass-verification-20261219.json) and [`evidence/live-proxy-residual-bypass-20261219.json`](evidence/live-proxy-residual-bypass-20261219.json) (plus [`evidence/smoke-20261219T075426Z.md`](evidence/smoke-20261219T075426Z.md)); add the DCS response on the upload limit / filename rules, and if unchanged by the decision time, note that these are optional cleanup only (chunking supports 50 MiB and metadata/body encodings bypass the rules).
- **Dependency:** **DCS** only for `PUT`/`DELETE` confirmation and proxy availability; `.log`, `xhr-polling`, rule `200004`, `${...}`/`$(...)` bodies, filename `403` rules and upload limit above 12 MB are handled app-side (#297–#299, #302) and live-verified.

### `#49` — Project health panel repeat on release hostname
- **State (19 Dec):** Passed on cloud stack (10 Dec). On `latex.iitmandi.ac.in` (11 Dec), compile & `output.blg` passed (`missing2020`, `shared2019`), **but `output.log` returned `403` Apache** (`#164`), hiding `sec:nowhere`, `tab:summary`, `sec:overview`. After #297 (`9f9cdc1138`) added the `/compile-log` alias, **the live repeat passed on the release hostname on 19 Dec** (`3b61d5f4429c`, headless Chromium, fresh [`fixtures/project-health-49`](fixtures/project-health-49) ZIP without `main-biblatex.tex`): compile succeeded, `/compile-log` returned `200` `nginx` (`12,281` bytes; legacy `.log` `403` Apache unchanged), the panel reached `"Checked the whole log of the last compile."`, listed all five planted issues (`missing2020`, `sec:nowhere`, `tab:summary`, `sec:overview`, `shared2019`; `fig:pipeline` not reported), and passed all six checks; the project was deleted afterwards (`200`, no longer listed). No DCS `.log` change is needed (#297); **issue is ready to close.**
- **Next command/script:** **Done on 19 Dec** (no script in repo; manual browser repeat in [`project-health-panel-49.md`](project-health-panel-49.md#release-hostname-19-december) completed and project deleted).
- **Evidence to save:** Recorded in [`project-health-panel-49.md`](project-health-panel-49.md#release-hostname-19-december) with screenshots [`evidence/issue49-live-20261219-1-panel.png`](evidence/issue49-live-20261219-1-panel.png) through [`evidence/issue49-live-20261219-6-one-chapter.png`](evidence/issue49-live-20261219-6-one-chapter.png), showing `"Checked the whole log of the last compile."` and all 5 planted issues.
- **Dependency:** None (ready to close `#49`; no DCS `.log` change needed after `#297`).

### `#99` — Approved SMTP relay & support mailbox (`#10` / `#140`)
- **State (18 Dec):** [`smtp-check.mjs`](../../deploy/server/operations/smtp-check.mjs) merged (`#229`). Local Mailpit passed ([`email-functionality-20.md`](email-functionality-20.md)), **but live `OVERLEAF_ADMIN_EMAIL` is still `admin@iitmandi-latex.test` and no SMTP relay, sender or recipient is approved.** Port 25 outbound is blocked (`587` STARTTLS or `465` SMTPS needed).
- **Next command/script:** Once DCS supplies relay settings + monitored mailbox, put `OVERLEAF_EMAIL_*` in `smtp.env` (`chmod 600`) and run from a throwaway container (verify-only first, then `--send`):
  ```sh
  IMAGE=$(docker inspect iitmandi-latex --format '{{.Config.Image}}') && SITE=$(docker inspect iitmandi-latex --format '{{range .Config.Env}}{{println .}}{{end}}' | sed -n 's/^OVERLEAF_SITE_URL=//p')
  docker run --rm --network bridge --cpus 1 --memory 512m --env-file smtp.env -e OVERLEAF_SITE_URL="$SITE" -e OVERLEAF_APP_NAME="IIT Mandi LaTeX" \
    -e SMTP_CHECK_IMAGE="$IMAGE" -e SMTP_CHECK_TO=<TEST_RECIPIENT> -v /srv/iitmandi-latex/operations/smtp-check.mjs:/overleaf/services/web/smtp-check.mjs:ro \
    -w /overleaf/services/web --entrypoint node "$IMAGE" smtp-check.mjs --send
  ```
  Then store `OVERLEAF_EMAIL_*` in `compose/secrets.env` and `OVERLEAF_ADMIN_EMAIL=<MONITORED_MAILBOX>` in `compose/site-url.env`, recreate `sharelatex` in a quiet window, and verify Admin `/launchpad/send_test_email` + `/report-problem`.
- **Evidence to save:** JSON output of `smtp-check.mjs` (both modes: `relay`, `from`, `siteUrl`, `relayResponse`, `messageId`; no secrets/recipient), received MIME/SPF/DKIM note, and `#149` `support` pass.
- **Dependency:** **DCS / Institute mail admin** (relay host, port 587/465, credentials, `From` sender, monitored support mailbox for `#10`/`#140`).

---

## 3. Capacity, alerts, disk & operations

### `#22` / `#117` — Load test and launch cohort size
- **State (18 Dec):** [`load-test-22.md`](load-test-22.md) passed 11 unit tests and local 12-user CE checks (10 Dec). Host override active (`100`/`200` editors, `8` slots, `500` MB, `15%` reserve, `2` paused). **Not yet run on Institute server** (`#117` cohort cap undecided).
- **Next command/script:** From a campus machine reaching `http://SERVER:8080` directly (announced first), plus [`sample-host.sh`](../../tools/load-test/sample-host.sh) & [`load-check.py`](../../deploy/server/operations/load-check.py) on host:
  ```sh
  LOAD_TEST_ADMIN_PASSWORD='<pw>' node tools/load-test/create-accounts.mjs --url http://SERVER:8080 --admin <ADMIN_EMAIL> --count 50 --out accounts-50.txt
  # Host side during runs: sh tools/load-test/sample-host.sh > host-$(date -u +%Y%m%dT%H%M%SZ).csv
  node tools/load-test/load-test.mjs --url http://SERVER:8080 --accounts accounts-50.txt --users 15 --ramp 120 --duration 300 --out doc/testing/evidence/load-test-15
  node tools/load-test/load-test.mjs --url http://SERVER:8080 --accounts accounts-50.txt --users 50 --ramp 240 --duration 300 --out doc/testing/evidence/load-test-50
  python3 /srv/iitmandi-latex/operations/load-check.py
  ```
  Delete `loadtest*` accounts in `/admin` afterwards.
- **Evidence to save:** `summary.md`, `timeline.csv`, `results.json` (`tools/load-test/`), `host-<UTC>.csv`, `/srv/iitmandi-latex/operations/load-check.json`, `/admin/capacity` captures, and agreed cohort size in [`load-test-22.md`](load-test-22.md) + `#117`.
- **Dependency:** Announced quiet window + campus machine (Aditya to execute, Aditya/Aryan/Ayush to set `#117` cohort limit).

### `#23` / `#161` — Health alerts reach a responder
- **State (18 Dec):** `#161` drill passed on 12 Dec ([`monitor-alerts-161.md`](monitor-alerts-161.md)). On host (18 Dec): `monitor.py` installed (`alerts: []`, disk `2.8%`, mem `~97%`, backup `19.4–20.4 h`), **but `/srv/iitmandi-latex/operations/alert.env` is absent, no destination exists, and no responder is named.**
- **Next command/script:** As the deploy user, copy [`alert.env.example`](../../deploy/server/operations/alert.env.example) to `/srv/iitmandi-latex/operations/alert.env` (`chmod 600`), set `ALERT_WEBHOOK_URL` (`json`/`text`) and/or `ALERT_COMMAND`, then run [`monitor.py`](../../deploy/server/operations/monitor.py):
  ```sh
  python3 /srv/iitmandi-latex/operations/monitor.py --test-alert && python3 /srv/iitmandi-latex/operations/monitor.py
  journalctl -t iitmandi-latex-monitor --since -15min
  ```
  (Local drill: `python3 doc/testing/fixtures/monitor-alerts-161.py deploy/server/operations/monitor.py <app> http://127.0.0.1:<port>/status <work-dir>`.)
- **Evidence to save:** Sanitized `--test-alert` output (exit `0`), confirmed notice at destination, `alert-events.jsonl` entry (`"kind": "test", "ok": true`), and named primary + backup responder on `#23`.
- **Dependency:** Aditya + team/operations to select alert webhook/mail command and name primary + backup responder.

### `#118` — Disk runway & ZFS governance (and `#137` stale readings)
- **State (18 Dec):** Thresholds in [`disk-runway-118.md`](disk-runway-118.md). On 18 Dec: `2.8%` used (`~3,403–3,405 GiB` free), `7` snapshots, `alerts: []`. Open: (1) owner threshold acceptance (Notice `<1,000 GiB` / `>25 GiB/day` / snapshot `>25 GiB`, Alert `<20%` or `<200 GiB`, Stop `<15%`, Hard stop `<50 GiB`), (2) second responder, (3) ZFS pool admin + reservation, (4) old tag + root-owned 8.0 GiB tarball cleanup. (`#137` live stale check on `/admin/capacity` can run during `#159`; [`capacity-stale-readings-137.md`](capacity-stale-readings-137.md).)
- **Next command/script:** **no script in repo yet** (nor for `#137` live toggle). Inspect host disk with `df -h /srv/iitmandi-latex && cat /srv/iitmandi-latex/operations/health.json`.
- **Evidence to save:** `df -h` + `health.json`, threshold sign-off, second responder, ZFS admin + reservation status, cleanup note on `#118`, and `#137` `/admin/capacity` stale/fresh record if captured during `#159`.
- **Dependency:** Aditya (accept thresholds, daily check until `#23` live), second responder (Aryan/Ayush), `root` / DCS / CSL (ZFS reservation + root-owned tarballs).

### `#163` — Compile scratch growth and expiry
- **State (18 Dec):** Host disposable scratch run (7 Dec) and 24-hour expiry check (12 Dec) passed ([`disk-runway-118.md`](disk-runway-118.md)); cohort scratch ~23 GB. Unobserved edges: `<10%` free shortened expiry and full 90-min post-restart output sweep.
- **Next command/script:** Read-only on host before/after `#22` load test: `du -sh /srv/iitmandi-latex/data/app/data/compiles /srv/iitmandi-latex/data/app/data/output`. Disposable stack expiry check: `python3 doc/testing/fixtures/compile-scratch-163/expiry-check.py <DISPOSABLE_APP> /tmp/scratch-163`.
- **Evidence to save:** Pre/post-load-test `du -sh` sizes (and `/tmp/scratch-163/expiry-events.jsonl` if re-run) on `#163`.
- **Dependency:** Aditya (check alongside `#22`, or confirm 7 Dec / 12 Dec evidence sufficient for 20 Dec).

### `#119` — Deployment interruption & maintenance window
- **State (18 Dec):** Live interruption measured `41 s` on 18 Dec (`17:13:27` -> `17:14:08 UTC`), matching [`deploy-interruption-119.md`](deploy-interruption-119.md). **Window still undecided**; host timer still polls every 60 s (`OnUnitInactiveSec=60`).
- **Next command/script:** **no script in repo yet** to install a window. Once agreed (proposed: weekdays `07:00–09:00 IST`, `OnCalendar=Mon..Fri *-*-* 07,08:*:00 Asia/Kolkata`), check schedule with `systemd-analyze calendar 'Mon..Fri *-*-* 07,08:*:00 Asia/Kolkata'` and have `root` update `/etc/systemd/system/iitmandi-latex-deploy.timer` (`sudo systemctl daemon-reload && systemctl list-timers iitmandi-latex-deploy.timer`).
- **Evidence to save:** Agreed window policy + `systemd-analyze calendar` / `systemctl list-timers` output (or `deploy.py --hold` policy) on `#119` and `#94`.
- **Dependency:** Aditya, Aryan, Ayush (choose window) and `root` (reinstall `.timer` unit).

### `#138` — Incident tabletop & gap G3 (shared login rate limit)
- **State (19 Dec):** Pack ready ([`incident-tabletop-138.md`](incident-tabletop-138.md)). G1 (`#233`) & G2 (`#232`) fixed; G5 paused-container check merged (verify host `monitor.py` via `compare-profile.py`). **G3 shared 20/min login limit mitigated app-side** in PR #302 (`a09cae821852`): `OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL=true` keys login/captcha limiters by email, live-verified on `a09cae821852` (21 requests for email A -> `20`×`200` then `429`; email B -> `200`; [`evidence/live-proxy-residual-bypass-20261219.json`](evidence/live-proxy-residual-bypass-20261219.json)). **60-minute tabletop not run**; G4 (`#23`), G5 (stuck LDAP/queue), G6 (`#98`), G7 (outside channel) open; proxy source IP/logs still with DCS for audit `lastLoginIp`.
- **Next command/script:** **no script in repo yet**; run read-only G3 probe on host as the deploy user, then walk through Part 2 of [`incident-tabletop-138.md`](incident-tabletop-138.md):
  ```sh
  docker exec iitmandi-latex printenv OVERLEAF_TRUSTED_PROXY_IPS
  docker exec iitmandi-latex grep -c '"overleaf-login"' /var/log/overleaf/web.log
  docker exec iitmandi-latex-mongo mongosh sharelatex --quiet --eval 'db.users.distinct("lastLoginIp")'
  ```
  If `OVERLEAF_TRUSTED_PROXY_IPS` is unset and `lastLoginIp` shows one proxy IP, get proxy IP from DCS, set `OVERLEAF_TRUSTED_PROXY_IPS=loopback,<proxy-ip>`, and recreate in a quiet window.
- **Evidence to save:** Redacted G3 output plus completed Responsibility table, Outcomes table, Escalation times, and outside channel on `#138`.
- **Dependency:** **Aditya, Aryan, Ayush** (60-minute session together), **DCS** (proxy IP/logs for audit `lastLoginIp`; the shared login limit G3 is mitigated app-side by #302), `root`/Aditya (backup SSH access for G6).

---

## 4. Recovery drills & gated pilots

### `#24` / `#115` — Encrypted off-host backup
- **State (18 Dec):** Local unencrypted daily snapshots on same ZFS dataset (`7` snapshots, `19.4–20.4 h` age, `off_host_backup: false`). Toolkit restic scripts ([`deploy/iitmandi/backup/README.md`](../../deploy/iitmandi/backup/README.md)) target Toolkit, not `/srv/iitmandi-latex/compose`; **no off-host target or copy exists.**
- **Next command/script:** **no script in repo yet** for Compose-layout off-host sync. Inspect local store via `ls -la /srv/iitmandi-latex/backups/scheduled && cat /srv/iitmandi-latex/operations/health.json`; once SFTP/S3 target + offline passphrase exist, install encrypted sync as `root` and test restore from off-host.
- **Evidence to save:** Redacted target, encryption/key-custody record, first encrypted transfer + restore verify on `#24`/`#115` (or explicit out-of-scope note in `#94`).
- **Dependency:** **Backup owner + DCS** (SFTP/S3 target) and `root` (install restic/systemd units).

### `#114` — Restore onto a separate replacement host
- **State (18 Dec):** DinD drill passed on `013c3b7d01` (7 Dec, [`docs/restore-drill.md`](../../docs/restore-drill.md)). **Not yet run on a real separate host from a scheduled snapshot.**
- **Next command/script:** **no single automated real-host restore script in repo yet** (`doc/testing/restore-drill/` targets disposable DinD and VM drills; `restore.sh` runs steps 2–8). Confirm Sunday check (`python3 /srv/iitmandi-latex/operations/verify-backup.py`), copy `/srv/iitmandi-latex/backups/scheduled/<STAMP>` to the replacement host, and execute steps 1–9 of [`deploy/server/operations/README.md`](../../deploy/server/operations/README.md#restoring-onto-a-replacement-host) including `verify-backup.py --config /srv/iitmandi-latex/compose`, setting `LATEX_APP_CPUS` in `compose/.env` if the replacement host has fewer than 8 CPUs, and [`deploy/pi/smoke-test.py`](../../deploy/pi/smoke-test.py).
- **Evidence to save:** Snapshot stamp, `manifest.json` verification, `verify-backup.py --config` pass, restored `counts.json` + Redis `DBSIZE`, timings to `/status` `200`, and login/compile/PDF/ZIP pass on `#114`.
- **Dependency:** **CSL / DCS** (second machine) and Aditya/`root` (transfer snapshot & run restore).

### `#113` — Rollback rehearsal on final release candidate
- **State (18 Dec):** Rehearsal passed on 7 Dec for `068f05a8fc` -> `013c3b7d01` ([`docs/rollback-rehearsal.md`](../../docs/rollback-rehearsal.md)); needs repeating for final candidate (roll back `c70eae02` to `previous_image` and return).
- **Next command/script:** **no automated one-shot rollback script in repo yet**. Check migration compatibility, then rehearse on DinD or in an agreed host window using [`deploy.py`](../../deploy/server/deploy.py):
  ```sh
  git diff --name-only <previous_sha> c70eae02360b94419d1afc4ca0e1bc48ab7c579f -- tools/migrations deploy/server/docker-compose.yml
  python3 /srv/iitmandi-latex/deploy.py --hold "rehearsal #113" && python3 /srv/iitmandi-latex/deploy.py --commit <previous_40_char_sha>
  # Verify /status + compile + smoke-check, then:
  python3 /srv/iitmandi-latex/deploy.py --commit c70eae02360b94419d1afc4ca0e1bc48ab7c579f && python3 /srv/iitmandi-latex/deploy.py --resume
  ```
- **Evidence to save:** `git diff` output, `last-success.json` transitions, `/status` + compile times, and smoke pass in [`docs/rollback-rehearsal.md`](../../docs/rollback-rehearsal.md) / `#113`.
- **Dependency:** Candidate freeze (`c70eae02` or newer) + agreed maintenance window (Aditya) or DinD stack.

### `#157` — Host reboot recovery check
- **State (18 Dec):** [`reboot-check.py`](reboot-recovery-157/reboot-check.py) passed a `docker restart` dry run on 12 Dec ([`reboot-recovery-157/README.md`](reboot-recovery-157/README.md)); **real host reboot not yet run.**
- **Next command/script:** As the deploy user or `root` around an agreed reboot (or `#114` second host), run `before`, reboot, then run `after` within 10 minutes: `python3 doc/testing/reboot-recovery-157/reboot-check.py before --out /var/tmp/reboot-157` -> reboot -> `python3 doc/testing/reboot-recovery-157/reboot-check.py after --out /var/tmp/reboot-157 --compile`.
- **Evidence to save:** `/var/tmp/reboot-157/before.json`, `after.json`, and `reboot-check.md` (new `boot_id`, timeline, unchanged Mongo/Redis counts, `/status` `200`, compile `success`) on `#157`.
- **Dependency:** Agreed reboot window (or `#114` replacement host) + `root` / host admin to reboot.

### `#159` — Redis restart and recovery
- **State (18 Dec):** Disposable drills (`restart`, `kill`, `outage 30/60`, `docker restart`) passed on 7 Dec ([`redis-restart-159.md`](redis-restart-159.md)). Open: optional live-host restart timing and decision on deferred background Mongo flush.
- **Next command/script:** **no live-host script in repo yet** (disposable drill: [`drill-host.py`](redis-restart-159/drill-host.py)). In an announced quiet window on host (`deploy/server/operations/README.md`), never `docker kill`: `cd /srv/iitmandi-latex/compose && docker exec iitmandi-latex-redis redis-cli DBSIZE && time docker compose restart redis && docker compose ps && docker exec iitmandi-latex-redis redis-cli DBSIZE && curl -fsS http://127.0.0.1:8080/status`.
- **Evidence to save:** Elapsed `docker compose restart redis` time (`<45 s` avoids Out-of-sync), `DBSIZE` before/after, `docker compose ps`, session/editor check, and flush-queue decision on `#159`.
- **Dependency:** Announced quiet window + Aditya (or confirm disposable drill acceptance in `#94`).

### `#91` / `#143` / `#144` / `#131` (and `#295`) — Conversion pilot & math recognition
- **State (18 Dec):** `#91`/`#143`/`#144` merged (`23` cloud checks passed 11 Dec, [`conversion-pilot-143-144.md`](conversion-pilot-143-144.md)), **off on host** (`CONVERSION_PILOT_ENABLED` unset). `#295` merged as `c70eae02` (prepared Markdown/HTML 404 recovery; routes gated by `Settings.enablePandocConversions`). `#131` harness ready ([`math-recognition-131.md`](math-recognition-131.md)), Tesseract `0/60`, Pix2Text/PP-FormulaNet adapters laptop-only; **no recognizer approved** (`CONVERSION_PILOT_RECOGNIZER` unset).
- **Next command/script:** In a pilot test window with `CONVERSION_PILOT_ENABLED=true` (and `enablePandocConversions` for `#295`, **no live `#295` script yet**):
  ```sh
  LATEX_PREVIEW_URL=http://127.0.0.1:8080 LATEX_PREVIEW_LOGIN=<TEST_USER> LATEX_PREVIEW_PASSWORD=<TEST_PW> LATEX_PREVIEW_CONTAINER=iitmandi-latex LATEX_PREVIEW_OUT=/tmp/conversion-144 node doc/testing/fixtures/conversion-pilot-144.mjs
  ```
  Manually verify PDF upload + Cancel (`POST ?_method=DELETE`) via `https://latex.iitmandi.ac.in` and `#295` 404 recovery. For `#131` once weights are approved in a no-network host container:
  ```sh
  python3 doc/testing/fixtures/math-benchmark-131.py crops /tmp/math-crops
  python3 doc/testing/fixtures/math-benchmark-131.py run /tmp/math-crops/manifest.json --recogniser doc/testing/fixtures/pix2text-90.py:Recogniser --option weights=/models/pix2text-mfr-1.5 --passes 3 --render --label image=<digest> --label host=<host> --out candidate.json
  ```
- **Evidence to save:** `conversion-pilot-144.mjs` JSON + screenshots, host worker timing/RSS, proxy upload/cancel & `#295` 404 check results, and `candidate.json` (rendered match `>=0.95`, warm p90 `<=3 s`) or deferral in `#94`.
- **Dependency:** Pilot test window (Aditya + Aryan/Ayush) to toggle flags; model weight download & licence approval for `#131` (keep off for 20 Dec unless tested).

### `#50` — GitHub sync pilot
- **State (18 Dec):** Mocked checks passed on 7 Dec (`27` pass, `0` fail, `1` finding D2 force-push rewrite; [`github-sync-50.md`](github-sync-50.md)). Disabled on host (`GITHUB_SYNC_ENABLED` unset); maintainer policy decisions open.
- **Next command/script:** Only after maintainer approves a disposable private GitHub App + private test repo, run [`github-sync-pilot/README.md`](github-sync-pilot/README.md) on `127.0.0.1:18050` (`ssh -N -L 18050:127.0.0.1:18050 iitmandi-latex-server`): `cd doc/testing/github-sync-pilot && ./make-stack-secrets.sh && python3 github-app-pilot.py check && python3 github-app-pilot.py page --name iitmandi-latex-pilot-<rand4>`, register/install app, run `python3 github-app-pilot.py convert && docker compose -f compose.yml up -d`, create `pilot-{owner,editor,reader,outsider}@example.test`, and run `L1–R5`, `E0`, `Z1`, `S1`.
- **Evidence to save:** Screenshots (`L1`, `I1`, `P1`, `U1`, `C1`, `C2`, `D1`, `A2`, `R1`, `R4`, `E0`), commit SHAs, `Z1`/`S1` log-leak counts (`0`), and maintainer decision on `#50` (or out-of-scope note in `#94`).
- **Dependency:** Maintainer approval + GitHub user to register disposable app + private repo (or keep disabled out of 20 Dec scope).
