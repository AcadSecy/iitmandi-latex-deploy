# Markdown and HTML conversion verification — Issue #69

The existing optional workflow imports one Markdown file as a new LaTeX project
and exports a LaTeX project as a Markdown or standalone HTML ZIP. HTML import is
not supported. Enabling the feature requires separate deployment verification;
this investigation did not enable institute conversion flags.

**Since 24 December 2026** the exports go through `services/clsi/pandoc/export.lua`
and run in the compile image: see [`word-export-53.md`](word-export-53.md). What is
written below on exports was measured before that.

## Focused correctness changes

Markdown/HTML export now checks that the selected primary source exists and is a
regular file. A missing root produces a useful conversion error without backend
paths. Conversion preparation failures clean the temporary directory and release
the existing lock. Successful Pandoc commands that report a missing include or
replacement of a missing image now produce a safe conversion error instead of a
silently degraded archive. Other warning categories remain nonfatal. Matching is
limited to the warning forms reproduced with Pandoc 3.9.0.2, so new converter
versions need verification. DOCX export behavior is unchanged.

## Measured portability boundaries

Synthetic direct exports preserved nested chapter content, math expressions and
PNG bytes, including Unicode filenames. Markdown import accepts a single file;
companion images and bibliography files are not uploaded by that contract.
Citations, bibliography formatting and links to non-image attachments are not
fully portable through these conversions. Missing assets must be corrected in
the project before exporting. No multi-file Markdown importer, HTML importer or
new DOCX functionality was introduced.

The focused unit regressions cover missing primary source classification,
preparation cleanup, the two observed loss-warning patterns and an unrelated
warning that remains nonfatal. Existing controller tests cover 422 propagation;
a bounded local HTTP experiment additionally verified the safe missing-root
response. The archive unit fixture now supplies its required upload-size setting.

## Field by field

`services/clsi/test/pandoc/export-fields.py` builds one LaTeX project that covers
common student elements. It exports the project as Word, HTML and Markdown using
the same Pandoc commands as `ConversionManager.js`, reusing `export_cases.py`
for the Word run, the reference file and the picture.

The script reads each export back with Python's standard library only:

- Word (`.docx`) is read as OOXML inside the ZIP archive.
- HTML (`.html`) is read with `html.parser`.
- Markdown (`.md`) is read as text.

It prints one Markdown table with columns `Field`, `Word`, `HTML` and
`Markdown`. Code judges every cell as `kept`, `changed: ...` or `lost`.

Run it inside the compile image with the same sandbox limits that
`.github/workflows/pi-image.yml` uses for `export_cases.py`. Set `BASE` to the
compile image name first:

```bash
docker run --rm --entrypoint python3 --user www-data --network none --read-only \
  --tmpfs /tmp:rw,exec,nosuid,nodev,size=512m \
  --tmpfs /var/lib/overleaf/tmp:rw,exec,nosuid,nodev,size=512m \
  --cap-drop ALL --security-opt no-new-privileges \
  --security-opt "seccomp=$PWD/services/clsi/seccomp/clsi-profile.json" \
  -v "$PWD/services/clsi:/clsi:ro" "$BASE" \
  /clsi/test/pandoc/export-fields.py
```

### Results

25 December 2026, in the compile image of build `56823a6420`:

| Field | Word | HTML | Markdown |
| --- | --- | --- | --- |
| Title | kept | kept | changed: in YAML front matter only |
| Author | kept | kept | changed: in YAML front matter only |
| Abstract | kept | kept | changed: in YAML front matter only |
| Sections (numbers and labels) | kept | kept | changed: explicit labels dropped |
| Cross-reference to section | kept | kept | changed: target id missing |
| Cross-reference to figure | kept | kept | kept |
| Cross-reference to table | kept | kept | kept |
| Cross-reference to equation | kept | kept | changed: target id missing |
| Inline formula | kept | kept | kept |
| Display formula | kept | kept | kept |
| Numbered equation | kept | kept | kept |
| Aligned equations | changed: literal & alignment marker in math text | kept | kept |
| Matrix | kept | kept | kept |
| Theorem and proof | kept | kept | changed: raw HTML <div> wrapper |
| Footnote | kept | kept | kept |
| Nested list | kept | kept | kept |
| Description list | kept | kept | changed: plain lines, list structure dropped |
| Table caption | kept | kept | changed: raw HTML <caption> |
| Table merged cells | kept | kept | changed: raw HTML table keeps spans |
| Table booktabs lines | changed: header rule only via Table style; top and bottom rules dropped | changed: CSS rules, not booktabs weights | changed: raw HTML table, booktabs rules dropped |
| Figure caption and picture | kept | kept | changed: raw HTML <figure> |
| Subfigures | kept | kept | changed: raw HTML <figure> |
| TikZ drawing | changed: rasterised to PNG | changed: rasterised to PNG | changed: rasterised to PNG |
| Code listing | kept | kept | kept |
| Verbatim | kept | kept | kept |
| Quotation | kept | kept | kept |
| Bold | kept | kept | kept |
| Italic | kept | kept | kept |
| Small caps | kept | kept | changed: raw HTML <span> |
| Colours | changed: colour dropped | kept | changed: raw HTML <span> |
| Link (\href) | kept | kept | kept |
| URL (\url) | kept | kept | kept |
| Citations (.bib) | kept | kept | kept |
| List of references | kept | kept | kept |
| Appendix | kept | kept | kept |
| Hindi text | kept | kept | kept |
| Special characters | kept | kept | kept |

## Validation limits

Local converter execution used an explicitly bounded, offline fallback image
because the configured image could not be obtained. Dependencies used an isolated
overlay because the tracked lockfile did not support immutable installation.
Full browser permissions, themes/mobile, history-backed conversion and prepared
nginx downloads remain unverified. An unchanged-base comparison reproduced five
controller failures caused by an undeclared enforcement assumption. The controller
unit fixture now selects enforcement and resets afterward, preserving production
rollout behavior and all assertions. The shared runner behavior for other Pandoc
exit-1 errors remains a
separate follow-up; the missing-root check avoids that path for this case.

Large generated fixtures, manifests, output archives, exact commands and before/
after evidence remain outside Git. Private review items are tracked separately
and are intentionally excluded from this document.

## Routes and reproduction

The feature-gated web import is `POST /project/new/import-document?type=markdown`.
Web export is `GET /project/:Project_id/download/conversion/:type`, with
`type=markdown` or `type=html`; the prepared download endpoint carries conversion
and build IDs. Internal CLSI routes are `POST /convert/document-to-latex` and
`POST /project/:project_id/user/:user_id/download/project-to-document`.
The frontend flag and a reachable conversion backend are both prerequisites.

With a supported dependency install, run the existing unit framework from the
CLSI workspace, selecting the manager/controller/cleaner/runner test files:

```bash
REQ_VALIDATION_MODE=enforce yarn workspace @overleaf/clsi exec vitest run \
  --config vitest.config.unit.cjs --maxWorkers=1 --no-file-parallelism \
  test/unit/js/ConversionManager.test.js \
  test/unit/js/ConversionController.test.js \
  test/unit/js/ConversionOutputCleaner.test.js \
  test/unit/js/DockerRunner.test.js
```

The local investigation used an equivalent isolated-overlay runner because the
tracked immutable install is unavailable. A separate unchanged-base snapshot
reproduced the five default-mode controller failures: 47 passed and 5 failed;
explicit enforcement passed all 52. The corrected fixture now passes in either
ambient mode. No production rollout setting was changed.
The actual workspace lint command was investigated separately: Yarn stops on a
tracked lockfile mismatch, while direct installed ESLint also finds no required
configuration in this checkout. Neither lint attempt is reported as passing.

Use disposable generated source projects with headings, nested lists, links,
tables, Unicode, math, citations, a bibliography, an included chapter and a PNG.
Record source hashes, converter/image identity and ZIP members. Compare semantic
content after import/export; byte-identical document serialization is not
required. A missing companion image now blocks the lossy export rather than
proving a successful round trip. Never reuse private research documents as tests.
