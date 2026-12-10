# Email functionality and local SMTP verification — Issue #20

## Purpose and scope

Document the Community Edition email flows, reproduce isolated local SMTP checks, and record the evidence supporting the Reply-To, logging and deployment-branding fixes. The tested base is `013c3b7d01d6b4353c2b1f3ac967c5a3564f3003` plus `issue20-validated.patch` (SHA-256 `3074f449696eda37728b43f0be706162866fc9bde9469267bc0b4520a3a38b1a`). The current review synchronization and its new unit-test results are recorded in [final integration verification](email-final-integration-20.md). Institute SMTP relay setup and verification are tracked separately in [#99](https://github.com/AcadSecy/iitmandi-latex-deploy/issues/99); local captures do not establish real-relay delivery.

This report and its companion [email inventory](email-inventory-20.md) follow the repository testing-note convention. Evidence and a portable verifier are under `evidence/email-20/`. Historical SMTP captures identify the earlier corrected source snapshot; final-branch checks are recorded separately below.

## Final integration checks

The contribution is based on staging `f69f7283a014b9efc10eea4f638d37a6e9aef419`. The four implementation changes are in commit `29ccd0b24c`; only the nine new tests received formatting adjustments from the proven snapshot. See [final integration verification](email-final-integration-20.md) for current test counts, baseline failure comparison, build, smoke and SMTP results. The original 14-capture evidence below retains its historical source/image provenance.

## Environment requirements

Docker Engine with Compose v2, an available corrected application image, MongoDB replica-set support, Redis, Python 3 for verification, and an optional Playwright browser for screenshots are required. The run used approximately 8 GiB available RAM and 38 GiB free disk before startup. Container caps were 1 CPU/2 GiB for the app, 768 MiB for MongoDB, and 128 MiB each for Redis/Mailpit. These are observations and test limits, not minimum production sizing.

The historical 14-capture image was newly built from complete corrected backend `services/` and `libraries/` source plus corrected CE settings, over a cached local runtime/dependency/frontend base. The runtime image reference was `sha256:8e940e6cef2430e0ed6cc64c10137009cad278fc7c80679c2da4feb0d697a3c7`; configuration digest `sha256:44cb9e59cc7a4c7a6a8317e4daa61453b213f377fa161d6a2b2ac72cfbcf5bac`. A later cached rebuild changed the tag manifest while retaining that configuration digest. This is SMTP backend verification, not a fresh release/frontend build. Image and source provenance is retained in the original post-fix evidence report.

Node 24.22.1 and the existing pinned Yarn/PnP/native dependency topology were used for the recorded isolated unit-test run. A conventional dependency installation and the repository's supported Node/Yarn versions are required for the proposed contributor commands below; those commands have not been validated on a clean install here.

## Isolated Mailpit setup

The executed lab used Compose project `issue20-postfix-review`, unique named app/Mongo/Redis volumes, and a dedicated `internal: true` network. Neither SMTP nor a Docker socket was published. Mailpit was pinned to `axllent/mailpit@sha256:df6c2541907e1be6fac21f509927cf6ed771617a1f4b361ef66d97bd05593d2d`, with no relay configuration. The network had no external route. A separate lab did not use institute SMTP credentials or servers.

The [Compose candidate](evidence/email-20/configuration/compose.json) documents the actual topology with required placeholders for secrets. Its image and secrets are supplied explicitly; no production configuration is imported. The [unset override](evidence/email-20/configuration/no-global-replyto.json) sets the global address to an empty string.

| Variable                         | Local verification value                            |
| -------------------------------- | --------------------------------------------------- |
| `OVERLEAF_APP_NAME`              | `IIT Mandi LaTeX`                                   |
| `OVERLEAF_SITE_URL`              | `http://localhost:18080`                            |
| `OVERLEAF_ADMIN_EMAIL`           | `support@iitmandi-latex.test`                       |
| `OVERLEAF_EMAIL_FROM_ADDRESS`    | `IIT Mandi LaTeX <noreply@iitmandi-latex.test>`     |
| `OVERLEAF_EMAIL_REPLY_TO`        | `support@iitmandi-latex.test`; empty for unset test |
| `OVERLEAF_EMAIL_SMTP_HOST`       | `mailpit`                                           |
| `OVERLEAF_EMAIL_SMTP_PORT`       | `1025`                                              |
| `OVERLEAF_EMAIL_SMTP_SECURE`     | `false`                                             |
| `OVERLEAF_EMAIL_SMTP_IGNORE_TLS` | `true`, for this internal lab only                  |
| `OVERLEAF_EMAIL_SMTP_LOGGER`     | `false`                                             |

A second run used a fresh harmless synthetic username/password and Mailpit's accept-any/insecure-auth test settings, restricted to the internal network. This probes logging during real authenticated delivery; it does not verify authentication against an institutional server. Do not copy the lab's insecure transport settings into the future institute SMTP configuration.

### Proposed setup commands — not executed during evidence preparation

Run from a new disposable lab directory after checking the project name, ports and available resources. Point `ISSUE20_POSTFIX_IMAGE` at a newly built corrected image whose provenance has been checked, not merely a pre-fix cached image.

```sh
umask 077
export ISSUE20_POSTFIX_IMAGE='issue20-postfix:013c3b7d'
export ISSUE20_INVITE_SECRET="$(openssl rand -hex 32)"
export ISSUE20_SESSION_SECRET="$(openssl rand -hex 32)"
# LAB_COMPOSE is a private copy of the publication Compose candidate.
export LAB_COMPOSE="$PWD/compose.json" # private lab copy of the configuration candidate
docker compose -p issue20-new-review -f "$LAB_COMPOSE" config --quiet
docker compose -p issue20-new-review -f "$LAB_COMPOSE" up -d

docker compose -p issue20-new-review -f "$LAB_COMPOSE" exec -T mongo \
  mongosh --quiet --eval 'rs.initiate({_id:"overleaf",members:[{_id:0,host:"mongo:27017"}]})'
```

Wait for replica-set primary election and application `/status` readiness. On the engine used for the executed run, Docker did not publish HTTP ports on the internal network. Loopback-only Python TCP forwarders connected the app's internal IP/port 80 to `127.0.0.1:18080` and Mailpit's port 8025 to `127.0.0.1:18025`; the recreated Mailpit used port 18027. The original post-fix `tools/run-runtime.py` and `tools/run-unset.py` retain this workaround. Their absolute paths, container names and private stop markers must be adapted to a new run; they are not generic deployment scripts. Do not remove network isolation to work around port publishing.

## Test accounts and prerequisites

Use only disposable `admin`, `owner`, `viewer`, `activation` and `capture` addresses under `iitmandi-latex.test`. No institute personal accounts or real project data are needed. Create the first three accounts with application registration/authentication handlers and a freshly generated private password; only `admin` has administrative rights. Keep account IDs and the password outside any published evidence. The historical driver reads a private `/var/lib/overleaf/issue20-private.json` containing `password` and a `users` name-to-ID map; that file was deleted during cleanup.

Create a synthetic project owned by `owner`. Send the invitation before assigning `viewer` read-only access. The recorded setup used `CollaboratorsHandler.promises.addUserIdToProject` for that prerequisite; it did not fabricate an email. A reader can then request editor access. Decline with notification enabled, request again, then grant with notification enabled. Transfer ownership only after the recipient is an eligible collaborator.

## Email inventory and generation procedures

The [complete inventory](email-inventory-20.md) separates captured CE flows, CE flows not exercised, feature gates, caller-backed subscription flows, and templates without a reachable sending caller. A template count is not a count of active email workflows. The 14 captures represent 12 scenario types; the access-request scenario repeats, and the admin test repeats with global Reply-To unset. Password-change and session-clear scenarios share the `securityAlert` template.

These actions were executed against the corrected runtime, with login cookies and fresh CSRF tokens. The request/response journal and newly received message IDs are in [http-actions.json](evidence/email-20/results/http-actions.json). Paths containing IDs below are route shapes, not reusable credentials.

| Action                         | Actual application trigger                                                      | Expected recipient               | Screenshot                                        |
| ------------------------------ | ------------------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------- |
| Administrative SMTP test       | Admin: `POST /launchpad/send_test_email`                                        | Chosen capture address           | `01-testEmail.png`                                |
| Password reset                 | `POST /user/password/reset`                                                     | Owner account                    | `02-passwordResetRequested.png`                   |
| Account activation             | Admin: `POST /admin/user/create`                                                | Newly created activation account | `03-registered.png`                               |
| Collaborator invitation        | Owner: `POST /project/{project}/invite`                                         | Viewer/invitee                   | `04-projectInvite.png`                            |
| Access request                 | Reader: `POST /project/{project}/request-access`                                | Project owner                    | `05-accessRequest.png`, `07-accessRequest.png`    |
| Access declined                | Owner: `DELETE /project/{project}/access-requests/{viewer}`, `notify: true`     | Requester                        | `06-accessRequestDeclined.png`                    |
| Access granted                 | Owner: `POST /project/{project}/access-requests/{viewer}/grant`, `notify: true` | Requester                        | `08-accessRequestGranted.png`                     |
| Ownership transfer             | Owner: `POST /project/{project}/transfer-ownership`                             | New and previous owner           | `09-ownershipNew.png`, `10-ownershipPrevious.png` |
| Email confirmation             | `POST /user/emails/send-confirmation-code`                                      | Owner's address                  | `11-confirmCode.png`                              |
| Password security notification | `POST /user/password/update`                                                    | Owner account                    | `12-passwordChanged.png`                          |
| Session security notification  | `POST /user/sessions/clear`                                                     | Owner account                    | `13-sessionsCleared.png`                          |
| Unset global address           | Recreate only isolated app/Mailpit, repeat administrative test                  | Capture address                  | `14-testEmail.png`                                |

The invitation's Reply-To must be `owner@iitmandi-latex.test`. Every ordinary message with the global configured must use `support@iitmandi-latex.test`. The unset ordinary message must omit Reply-To. All senders must be `IIT Mandi LaTeX <noreply@iitmandi-latex.test>`.

## Capture, sanitization and automated verification

The run retrieved each actual Mailpit message's JSON, headers and raw MIME before changing the lab configuration. Raw files are retained privately with restricted permissions, outside the published evidence directory. Published JSON and screenshots replace action tokens and confirmation codes with redaction markers. Browser response interception redacted the actual Mailpit UI for screenshots; it did not edit received messages. All 14 screenshots were individually inspected during evidence preparation.

The verifier checks exact sender/recipients/Reply-To, message and scenario association, visible branding and placeholders, HTML and plain-text content, and action URLs including scheme, host, port, route and query parameters. It does not open every destination or prove a code/token can complete its action. Hidden href values are checked from message data, not inferred from pixels.

### Commands executed during evidence preparation

These commands recheck preserved evidence; they do not start services or generate new email. The copied verifier is unchanged; its 19-test harness only adapts baseline fixture lookup to publication-relative paths. Run from the repository root:

```sh
python3 doc/testing/evidence/email-20/tools/verify_messages.py \
  --manifest doc/testing/evidence/email-20/results/all-runtime-manifest.json
python3 doc/testing/evidence/email-20/tools/test_verifier.py
```

Expected and recorded preparation result: 14/14 sanitized messages pass, and all 19 verifier tests pass. The baseline fixture test expects the original 12 Reply-To mismatches and passing invitation override; those expected baseline failures are not post-fix regressions.

### Previously executed corrected-source checks

The historical command was `tools/run-source-tests.sh final-runtime-source` in the post-fix evidence workspace. It ran a network-disabled capped container with the corrected source mounted at its required PnP path, using cached native dependencies; its original full export is retained at the immutable revision linked by `historicalCorrectedSource` in [the consolidated test summary](evidence/email-20/final-run/automated-tests.json). That entry preserves the historical totals, seven file results and original artifact hash. No existing repository worktree supplied writable source to that test run.

The two historical branding checks ran `node tools/branding/rebrand-locales.mjs --check` and `node tools/branding/rewrite-help-links.mjs --check` against the corrected source, both exit 0.

### Proposed contributor checks after integration — not executed here

Run with supported dependencies in the new contribution worktree:

```sh
(cd services/web && yarn test:unit test/unit/src/Email --maxWorkers=1)
node tools/branding/rebrand-locales.mjs --check
node tools/branding/rewrite-help-links.mjs --check
yarn format server-ce/config/settings.js \
  services/web/app/src/Features/Email/EmailSender.mjs \
  services/web/test/unit/src/Email/CEEmailConfiguration.test.mjs \
  services/web/test/unit/src/Email/EmailSender.test.mjs \
  docker-compose.yml
```

Also run the repository's Build and check workflow for an amd64 release build and startup/login/project/compile/sandbox checks. Rebuild and repeat the local SMTP cases on the final integrated revision if it differs from the proven snapshot. The formatter was unavailable in the experimental dependency topology, so no successful formatting check is claimed.

## Recorded results and confirmed fixes

| Check                                   | Result                                                                      |
| --------------------------------------- | --------------------------------------------------------------------------- |
| Baseline ordinary global Reply-To       | 12/12 missing                                                               |
| Corrected ordinary global Reply-To      | 12/12 correct                                                               |
| Invitation-specific owner override      | Preserved                                                                   |
| Global Reply-To unset                   | No header on actual ordinary message                                        |
| Raw received-message verification       | 14/14 pass                                                                  |
| Independent raw MIME header parsing     | 14/14 pass                                                                  |
| Sanitized received-message verification | 14/14 pass                                                                  |
| Email regression selection              | 158 passed, 0 failed, 0 skipped; seven files                                |
| Verifier regression selection           | 19 passed                                                                   |
| Branding scripts                        | Both exit 0                                                                 |
| Screenshots                             | 14 individually inspected and ready for publication                         |
| Authenticated SMTP logging probe        | Synthetic delivery succeeded; no settings dump or credential sentinel found |
| Controlled invalid-recipient probe      | HTTP 500, zero deliveries; useful error diagnostic retained                 |

The six-file patch fixes the sender-facing key (`email.replyToAddress`) in CE environment mapping, removes the unconditional settings dump, changes the Docker application-name default, and changes the root Compose example default. Nine regression tests cover the defects and compatibility behavior. Existing explicit Reply-To precedence is preserved. No template rewrite was needed for the captured workflows.

## Screenshots

The [publication manifest](evidence/email-20/screenshots-manifest.json) maps each screenshot to its actual message ID, expected sender/recipient/Reply-To, workflow, action route and SHA-256. It records full-resolution visual inspection and redaction status. See also the [readable manifest](evidence/email-20/screenshot-manifest.md). All 14 Mailpit screenshots are published at the relative repository paths in these manifests and are linked from Draft PR #228. The UI's HTML Check percentages are Mailpit diagnostics, not these verification counts.

## Known limitations and acceptance gaps

No institute SMTP, TLS negotiation, production authentication, inbox delivery or deliverability was tested. The original 14-capture run did not perform a fresh release/frontend build, full application suite, compile/PDF smoke test, or institute-server deployment. Final-branch checks are recorded separately in the integration report. The logging probe establishes the observed default dispatch path, not a universal guarantee about all operator-enabled transport debugging. An invitation was not repeated in the unset runtime, though override behavior was tested with the global set and in regression tests. Completing each emailed action in a browser remains untested. Security help links have the expected configured origin/route, but destination-page availability and content were not checked. Feature-gated and subscription scenarios remain separately classified rather than silently counted as covered.

## Institute SMTP relay follow-up — #99

After maintainer implementation agreement and an approved institutional test window, obtain the SMTP host/port, required STARTTLS or implicit TLS mode, approved From/Reply-To identities, recipient policy and a credential owner through the normal private channel. Configure secrets only in approved private deployment storage. Confirm the final image/revision, enable only the approved SMTP configuration, and repeat the applicable CE workflows to consenting test inboxes. Record both received HTML/plain-text/MIME headers and timestamps without publishing credentials or action tokens. Check From/Reply-To, institutional site HTTPS origin, action destinations, authentication/TLS results, spam/junk placement and delivery failures. Validate SPF/DKIM/DMARC alignment with the institute mail administrator where applicable.

Run student/admin login, open an existing project, compile and verify PDF behavior on the final build. After the reviewed merge is deployed through the normal staging pipeline, check the feature on the institute test server and attach a sanitized screenshot on Issue #20. Keep `Refs #20` for this contribution. Track relay setup and real-relay delivery acceptance in #99; do not claim relay verification from these local captures.

## Cleanup and reproduction record

The executed lab was stopped; sessions/codes, reset and invitation tokens were invalidated; its private credential file was removed; loopback forwarders exited. Only lab resources were touched. Images and lab volumes were retained for inspection. Original containers, all four worktrees and the baseline's 50 checksums stayed unchanged.

For another capture run, create a fresh uniquely named lab and new evidence output directory; do not overwrite the baseline or these post-fix captures. Preserve raw evidence privately, publish only redacted candidates, then invalidate the disposable authentication state and stop only that Compose project. Do not use a global Docker prune or delete unrelated volumes.
