# Issue #20 verification evidence

Three distinct cohorts are retained:

- `baseline-messages/`: 13 original pre-fix fixtures, consumed by the unchanged 19-test verifier suite to establish 12 missing global Reply-To headers and the preserved invitation override.
- `sanitized-messages/`: 14 historical corrected-image captures, including the unset case. They correspond to all 14 required Mailpit images in `screenshots/`.
- `final-run/sanitized-messages/`: 13 distinct captures from the fresh application image, plus its source/image provenance, nine passing smoke checks and one editor screenshot.

These are different received messages, not duplicate fixtures. Historical captures are not relabeled as final-image screenshots. All mail addresses are synthetic `.test` accounts; screenshots are byte-identical to the reviewed sanitized originals. No raw MIME, populated secret configuration, private runtime logs, credentials or browser profiles are shipped.

From this directory, replay the preserved evidence without starting an application:

```sh
python3 tools/verify_messages.py --manifest results/all-runtime-manifest.json
python3 tools/verify_messages.py --manifest final-run/results/runtime-manifest.json
python3 tools/test_verifier.py
```

Recorded results are 14/14 historical and 13/13 fresh captured-message checks, and 19/19 verifier tests. Before/after evidence remains in `results/baseline-verifier-v2.json`, the baseline expectations and actual message cohorts. `final-run/automated-tests.json` contains current test results plus compact historical test/branding records and original report hashes. The historical no-auth logging observation is retained as a separate phase in `results/security-logging-auth.json`.

`final-run/fresh-build.log` is explicitly an exact-line excerpt, preserving build phases, warning summaries and image export. `final-run/fresh-image-provenance.json` links the unchanged full published log at its original immutable commit and records both its hashes and exact excerpt line ranges. Historical backend-overlay provenance is in `configuration/source-provenance.json` and `results/image-provenance.json`; it is distinct from the fresh-image record.

See [final integration verification](../../email-final-integration-20.md) for source revisions, real test counts, the completed CI result and remaining institute SMTP acceptance. [Screenshot manifest](screenshot-manifest.md) and `screenshots-manifest.json` preserve all 14 message/header associations and image checksums. The evidence-wide `manifest.json` hashes every retained file except itself.

The inherited redactor also masks digit-only six-character CSS colors in sanitized HTML. Those JSON copies support content/header/URL checks, not pixel-faithful rendering. Raw checks ran before redaction; originals remain private. Mailpit's UI HTML Check percentages are unrelated to verifier pass counts.
