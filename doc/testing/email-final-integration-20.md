# Issue #20 final integration verification

Verified on 8 December 2026 (Asia/Kolkata), on branch `c/email-branding-tests-20`, based on staging `f69f7283a014b9efc10eea4f638d37a6e9aef419`. Application changes and the nine regression tests are in `29ccd0b24c8ae3791340fea3e10f4970cd3ddb24`; subsequent documentation commits do not change the tested application source. **Refs #20**: local verification does not complete institute SMTP or deployed acceptance.

## Review synchronization after #229 — 10 December 2026

Current staging base: `aa8c2a555a830a1d9c8b56a28309f8246bd816c3`. It includes merged PR #229 (`21a315cc0c6f1569b36e85f1ae8700c288f99bfe`). A normal merge into the Issue #20 branch produced `78259de297631115b570e2d308d7ee671bd5d2b5`; README and EmailSender tests merged automatically with no manual conflict resolution or history rewrite.

The current Issue #20-only application changes are the global Reply-To mapping and institutional Docker/root-Compose defaults. SMTP-settings log removal is inherited from #229, whose regression test checks all five console methods. The overlapping `does not log SMTP credentials during dispatch` test from #228 was removed; the inherited test is unchanged. Both Reply-To tests and all six CE configuration tests remain: eight Issue #20-specific regression tests in total.

The synchronized source was tested again using the isolated Node 24.22.1/Vitest driver selecting the complete `test/unit/src/Email` directory. These are new unit-test results, not reused capture-era results:

| File                 | Collected |  Passed | Failed | Skipped |
| -------------------- | --------: | ------: | -----: | ------: |
| BaseEmailLayout      |         6 |       6 |      0 |       0 |
| CEEmailConfiguration |         6 |       6 |      0 |       0 |
| EmailBuilder         |       123 |     123 |      0 |       0 |
| EmailHandler         |         7 |       7 |      0 |       0 |
| EmailMessageHelper   |         2 |       2 |      0 |       0 |
| EmailSender          |        13 |      13 |      0 |       0 |
| SpamSafe             |         1 |       1 |      0 |       0 |
| **Total**            |   **158** | **158** |  **0** |   **0** |

The total is still 158 because staging added one logging test and the redundant #228 test was removed. Portable checks passed again: historical messages 14/14, fresh-image messages 13/13, verifier tests 19/19; both branding scripts passed. The [CI Web job](../../.github/workflows/ci.yml) includes the entire email directory, including CEEmailConfiguration; this workflow requires manual dispatch. The automatically triggered Server image workflow is a separate check.

All historical message bodies, screenshots, raw-check summaries, fixtures and source/image provenance remain byte-identical to the reviewed collection. Their recorded revisions still apply. No application image was built and no SMTP messages were recaptured on the synchronized source. The older related-suite baseline failures below are historical; that broader selection was not rerun for this synchronization.

Institute SMTP relay setup and real-relay verification are tracked in [#99](https://github.com/AcadSecy/iitmandi-latex-deploy/issues/99). Keep `Refs #20` for this contribution. Local capture evidence is not proof of institute relay delivery or complete browser execution of every emailed action. The original implementation and test records below describe the pre-synchronization source; they are preserved rather than relabeled as new results.

## Historical implementation

The CE environment mapper now writes `email.replyToAddress`, matching `EmailSender`. Explicit per-message Reply-To retains precedence, followed by the configured global address, then omission. The unconditional complete SMTP-settings log was removed while existing error reporting remains. CE Docker and root Compose defaults now use `IIT Mandi LaTeX`; custom environment overrides remain supported. Source changes are minimal; no dependency version or lockfile changed.

The [email inventory](email-inventory-20.md) reconciles 41 templates rather than treating each as active CE mail: 11 captured keys, one additional feature-gated key, six caller-backed subscription keys and 23 definitions without an established reachable local producer. Uncaptured CE variants reuse existing keys. Password-change and session-clear notifications share `securityAlert`.

## Final automated tests

These are actual runs against the integrated source, not reuse of the earlier 158 result. Tests used Node 24.22.1, pinned cached dependencies and a network-disabled container capped at one CPU/1 GiB. The Issue #20 source was mounted at the isolated test container's dependency topology. Machine-local paths in retained failure stacks are normalized to `<source-root>` and `<dependency-cache>`; actual outcomes and raw-report hashes are unchanged.

| Selection                                         | Collected |  Passed | Failed | Skipped |
| ------------------------------------------------- | --------: | ------: | -----: | ------: |
| Email: seven files                                |       158 |     158 |      0 |       0 |
| Password reset and collaborators: ten files       |       428 |     420 |      8 |       0 |
| **Final integrated total**                        |   **586** | **578** |  **8** |   **0** |
| Unchanged current staging: same related selection |       428 |     420 |      8 |       0 |

All eight failed test names match on unchanged current staging. Seven are `CollaboratorsController` request-validation expectations under the default mode; one is `CollaboratorsInviteController` expecting `/register` where the empty settings fixture produces `/login`. No assertions were weakened and these failures were not counted as passes. No introduced failure was identified. The [machine-readable summary](evidence/email-20/final-run/automated-tests.json) records exact file counts, failure names/messages and raw report hashes. The full application suite and database-backed acceptance suites were not run.

The first environment attempt lacked an ignored unplugged `esbuild` dependency. Restoring the already-pinned ignored dependencies fixed test setup without changing the lockfile. The synthetic account bootstrap initially omitted required `analyticsId`; adding a random fixture identifier fixed it. Neither was an application regression.

The relocated verifier passed 19/19 tests, all 14 historical sanitized messages passed again, and both branding scripts exited 0. Commands actually executed from the repository root:

```sh
python3 doc/testing/evidence/email-20/tools/verify_messages.py \
  --manifest doc/testing/evidence/email-20/results/all-runtime-manifest.json
python3 doc/testing/evidence/email-20/tools/test_verifier.py
node tools/branding/rebrand-locales.mjs --check
node tools/branding/rewrite-help-links.mjs --check
```

Email and related unit selections used the isolated driver's `run-tests.sh final-email test/unit/src/Email` and `run-tests.sh final-related test/unit/src/PasswordReset test/unit/src/Collaborators`. The staging comparison used an archived clean base with the same dependency mounts. Equivalent contributor commands with supported installed dependencies are:

```sh
(cd services/web && yarn test:unit test/unit/src/Email --maxWorkers=1)
(cd services/web && yarn test:unit test/unit/src/PasswordReset test/unit/src/Collaborators --maxWorkers=1)
```

These equivalent Yarn commands are reproduction suggestions; the isolated Node/Vitest driver was the command actually executed. See the earlier [setup/testing guide](email-functionality-20.md) for isolation and account requirements.

## Formatting and lint

Prettier 3.7.4 was downloaded into temporary tooling and the repository's `.yarn/patches/prettier-npm-3.7.4.patch` applied. No dependency manifest or lockfile changed. With options matching surrounding source style (`--no-semi --single-quote --trailing-comma es5`), the changed email module and both test files pass. Introduced test formatting was fixed. The settings file and root Compose example retain formatting warnings reproduced on their unchanged base files; unrelated formatting was preserved. New Markdown/JSON documentation is formatted separately with the pinned formatter.

The repository has no discoverable Prettier configuration. ESLint 10.4.0 starts but is **BLOCKED** because current staging and this branch contain no `eslint.config.js`, `.mjs` or `.cjs`. No ad hoc lint policy was added. [Actual ESLint output](evidence/email-20/final-run/eslint.log) and [source formatting output](evidence/email-20/final-run/format-source.log) are retained. This is not a claim of a clean repository lint or full formatting check.

## Fresh build

**PASS.** The normal `server-ce/Dockerfile` built a new application from the clean tracked source archive of `29ccd0b24c8ae3791340fea3e10f4970cd3ddb24`. It used existing local `iitmandi-latex-base:local` as the OS/Node/TeX base and `--no-cache` for application steps; it did not copy a previous application image or compiled frontend assets. Yarn installed production dependencies, Pug templates were recompiled, frontend dependencies installed, Webpack ran, the Pyodide bundle was fetched, and production dependency focusing completed. BuildKit dependency download cache mounts were permitted, consistent with the documented build process.

The following records the executed build command with its temporary context path normalized to `$ISSUE20_BUILD_CONTEXT`. This denotes the clean `git archive` directory, containing the same source archive/REVISION as `server-ce/Makefile`; it is not a repository-specific absolute path:

```sh
docker build --no-cache --progress=plain --file server-ce/Dockerfile \
  --build-arg OVERLEAF_BASE_TAG=iitmandi-latex-base:local \
  --label com.overleaf.ce.revision=29ccd0b24c \
  --tag issue20-final:fresh "$ISSUE20_BUILD_CONTEXT"
```

Image ID: `sha256:7d187b175fd68e1f1d393dd3fbadf2efb5d65fae9fa750718b35da5f3f1656d8`.

The revision label is the abbreviated source commit; `/overleaf/source/REVISION` contains the full source commit above. Running-container settings and email-module hashes match the branch source. Image application-name default is institutional. The build context was a clean archive, excluding local secrets, dependency folders, private logs and browser profiles. It contains only source's synthetic test values, not institutional credentials. See [image provenance](evidence/email-20/final-run/fresh-image-provenance.json) and the [exact-line build excerpt](evidence/email-20/final-run/fresh-build.log). The excerpt retains dependency-install completion, Pug/Webpack compilation, both size-warning summaries, Pyodide setup, production refocusing, source/configuration copies and image export. The unchanged full log is linked at its original immutable commit in provenance, with original hashes and exact retained line ranges. Webpack's two warnings concern asset and entrypoint size; compilation succeeded. Yarn also reported dependency peer warnings.

## Fresh-image smoke and email checks

A separate `issue20-final-verify` Compose project used fresh app/Mongo/Redis volumes and an internal network, no Docker socket and no Mailpit relay. App access was loopback-only at port 18081, Mailpit UI at 18026. Only synthetic `.test` accounts and a harmless SMTP authentication sentinel were used. All nine recorded smoke checks passed: startup, login, project creation, HTTP opening, browser opening, browser editing, persistence readback, LaTeX compilation and PDF download. The initial readback fixture passed `fromVersion=undefined`; correcting it to `0` confirmed the actual edit persisted.

![Fresh-image browser editing and PDF](evidence/email-20/final-run/smoke-editor.png)

The smoke compile ran inside the disposable application with `SANDBOXED_COMPILES=false` and no Docker socket. This proves basic compilation/PDF output, **not sandbox isolation**. This local run does not establish sandbox isolation. Completed PR workflow evidence is linked below; institute-server checks remain outstanding. [Smoke results](evidence/email-20/final-run/smoke-results.json).

The fresh image then generated 13 genuine application emails covering all 12 original scenario types: admin test, password reset, activation, invitation, access request/decline/retry/grant, two ownership notifications, confirmation code, password change and session clear. **13/13 raw checks and 13/13 sanitized checks passed** using the existing verifier with the isolated origin changed to `http://localhost:18081`. Twelve ordinary messages have global support Reply-To; the invitation retains the owner's override. Sender, HTML/plain-text content, visible branding and application URL paths/query values passed. The logging sentinel and settings dump were absent after authenticated SMTP delivery. The inherited redactor also masks digit-only six-character CSS colors in sanitized HTML; sanitized copies do not certify CSS/rendering fidelity. Raw verification occurred before redaction. Raw MIME is private; [sanitized captures and scenario manifest](evidence/email-20/final-run/results/runtime-manifest.json), [checks](evidence/email-20/final-run/results/runtime-verification.json), [security result](evidence/email-20/final-run/results/security-logging.json).

The fresh-image run did not repeat global unset. That case is supported by the historical actual unset capture, identical final settings/sender source hashes, and final regression tests. Its screenshot remains `14-testEmail.png`; it must not be represented as a new-image screenshot. The original 14 Mailpit screenshots remain historical, individually re-inspected and byte-identical; [manifest](evidence/email-20/screenshot-manifest.md). There is one additional fresh-image editor screenshot above, so there are 14 Mailpit screenshots plus one smoke screenshot, not 15 email captures.

## Completed CI

[Server image run 221](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48095441937) completed successfully for pushed commit `bb858c120075afa595df5a0436cb506bffd2e664`. This is the existing workflow result, not a new run for these uncommitted documentation/evidence cleanup edits. Full institutional acceptance remains outstanding.

## Acceptance and cleanup

| Requirement                                                 | Status                | Evidence / remaining work                                                                                       |
| ----------------------------------------------------------- | --------------------- | --------------------------------------------------------------------------------------------------------------- |
| Source/caller inventory                                     | PASS                  | All 41 keys classified with gates and callers                                                                   |
| Captured CE branding, sender, links and Reply-To            | PASS                  | 13 fresh-image messages plus original 14-capture matrix                                                         |
| Every applicable CE variant captured                        | PARTIAL               | Variants/gated definitions listed separately in inventory                                                       |
| No upstream branding across all potential enabled templates | PARTIAL               | Subscription/gated retained text is not claimed clean                                                           |
| Global, override and unset behavior                         | PASS                  | Fresh global/override, historical unset and final regression tests                                              |
| SMTP credential dump removal                                | PASS                  | Final authenticated-delivery sentinel check                                                                     |
| Email tests and portable verifier                           | PASS                  | 158/158 and 19/19                                                                                               |
| Adjacent tests                                              | PARTIAL               | 420/428; same eight failures on unchanged staging                                                               |
| Formatting and lint                                         | PARTIAL               | New tests/module checked; two baseline warnings and missing lint config                                         |
| Fresh application build                                     | PASS                  | Current source, dependency install and frontend compilation                                                     |
| Ordinary local editing/compile/PDF smoke                    | PASS                  | Nine recorded smoke checks                                                                                      |
| Sandbox isolation                                           | NOT TESTED            | No Docker socket mounted; normal CI check required                                                              |
| Institutional SMTP/TLS/deliverability                       | BLOCKED               | Approved institute configuration/test window not available                                                      |
| Every emailed action completed in browser                   | NOT TESTED            | Destination construction checked, not full action completion                                                    |
| Institute-site origin and deployed acceptance               | NOT TESTED            | Localhost used; post-merge institute test remains                                                               |
| Required PR CI                                              | PASS on pushed commit | Server image run 221 succeeded for `bb858c120075afa595df5a0436cb506bffd2e664`; cleanup edits remain uncommitted |

Submission was explicitly authorized as a Draft; maintainer review remains required before merge. Keep `Refs #20`, leave the issue open, and do not alter production or institutional SMTP for this local contribution. After preserving evidence, only the new lab was stopped; sessions/codes/reset/invitation tokens were invalidated and its private bootstrap credential file removed. Original evidence and existing development containers/worktrees were preserved.
