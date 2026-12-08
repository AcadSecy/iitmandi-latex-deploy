# Issue #20 sanitized publication candidate

Historical evidence contains 14 individually inspected Mailpit screenshots, 14 sanitized post-fix messages, 13 sanitized baseline fixtures for the regression verifier, portable verification scripts, selected result summaries and source/image provenance. All accounts use the synthetic `.test` domain. The screenshots are byte-identical copies of the sanitized originals; no extra masking was needed. No raw MIME, populated secret configuration, private runtime logs or authentication credentials are included.

Run from this directory:

```sh
python3 tools/verify_messages.py --manifest results/all-runtime-manifest.json
python3 tools/test_verifier.py
```

Package-preparation results: 14/14 captured-message checks, 19/19 verifier tests. Historical corrected-source tests: 158/158; both branding checks passed. The baseline test intentionally expects 12 pre-fix Reply-To mismatches and a preserved invitation override.

See `screenshots-manifest.json` for exact workflow/header associations, original Mailpit IDs, inspection results, redaction status and image checksums. Mailpit UI HTML Check percentages are unrelated to these pass counts. `manifest.json` lists SHA-256 checksums for every file here except itself. Source base plus validated patch identifies the corrected snapshot; the image used cached dependencies/frontend assets. Institute SMTP and deployed acceptance remain outstanding. No published screenshot URLs exist yet.

## Final integrated source

`final-run/` contains 13 new sanitized fresh-image messages, the normal-Dockerfile build log and provenance, nine passing smoke checks and one editor screenshot. See [final integration verification](../../email-final-integration-20.md). The cached-frontend limitation above applies to the historical image; the final image compiled its frontend from source. Historical Mailpit screenshots are not relabeled as new-image screenshots.

The inherited redactor also masks digit-only six-character CSS colors in sanitized HTML. These copies support content/header/URL checks, not pixel-faithful rendering. Raw received messages were verified before redaction and retained privately.
