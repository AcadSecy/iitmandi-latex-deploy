# PDF to LaTeX conversion pilot (#91, #143, #144)

**Status, 24 December 2026:** Each file is read in a container of its own. Off in `deploy/server/server.env` until the checks under [What was not verified](#what-was-not-verified) have passed on the Institute server; the host-only `site-url.env` can turn it on there for the checks.

A user picks **New project → PDF to LaTeX (pilot)** and uploads a PDF, a scan or a photo of a printed page. A worker reads it page by page and describes headings, paragraphs, lists, tables, formulas and figures, and the app makes an editable LaTeX draft of that. The user sees each page of the original beside the draft, with notes on what to check, and edits the draft. **Accept and create project** makes a project from the edited draft and the original through the existing ZIP upload. **Cancel** deletes the upload and the draft and makes nothing.

## Turning it on

It needs three things, which `deploy/server` has:

- sandboxed compiles (`SANDBOXED_COMPILES=true`), as the compile service starts the containers;
- `CONVERSION_PILOT_IMAGE`, the app's own image. `deploy/server/docker-compose.yml` sets it to the image that is running, so it changes with every deployment and nothing else has to be pulled;
- `CONVERSION_PILOT_ENABLED=true`.

Without the last one, the module adds no routes, no menu item and no settings. With it but without the first two, every conversion ends with "Files cannot be converted right now", since there is no other way to read a file. The log says `conversion pilot enabled` at start. A value outside its range is logged as a warning and replaced by its default, so a typo cannot lift a limit.

Turn it on only with an image that has `services/clsi/app/js/PdfToLatexSandbox.js`.

## What can be converted

| Input | What comes out |
| --- | --- |
| Ordinary PDF | Title, authors, abstract, headings, paragraphs, bold and italic, lists, footnotes, references with `\cite`, code, ruled tables with captions. Words broken at a line end are joined; running titles and page numbers are left out and named in a note |
| Two columns | The left column, then the right, in one column |
| Formulas | LaTeX, when typesetting that LaTeX again gives the same characters in the same places. Else the formula is shown as in the original, with the reading in a comment. Formulas inside a line that could not be confirmed are kept and counted in a note |
| Figures, charts and diagrams | Shown as in the original, by clipping that part of `original.pdf` |
| Scan or photo of a printed page, English or Hindi | Text by Tesseract. Pages that are tilted, turned, dim, unevenly lit, on a dark table at an angle, or small are straightened first. Words and formulas it is not sure of stand in the line as they are in the original. Tables and formulas are shown as in the original |
| PDF from Word | As above. Formulas from its equation editor too: the heights of brackets, sums and roots are read from the embedded font (`outlines.py`) |
| Hindi PDF | A page is read from a picture of it when more than 12% of its letters are Devanagari, as Devanagari in PDFs is seldom stored in reading order. The same goes for a page with more than 20% of its letters in an old Hindi font such as Kruti Dev. With less Hindi than that, the text of the page, its Hindi words included, comes from the PDF itself. A draft with Hindi text uses XeLaTeX, which its first line selects |
| Handwritten page in English | Lines of text as paragraphs, formulas inside them and on their own as LaTeX, drawings as in the original. Lines it is not sure of stand in the draft as pictures. A note asks to check every word |
| Page that cannot be read, such as handwriting in Hindi | The page as a picture, with a note |
| Protected, damaged, too long or too large file | Refused with its reason; nothing is kept |

What it does not do:

- **Handwriting** is read by `worker/handwriting.py`, in English only, and always needs checking. On six pages by five writers (two exam answers, four text samples, 372 words) 81% of the words came out right, and 77% of them after ruled lines and shadows were added. The word list was tuned on the same pages, so expect somewhat less. On pages made up of real handwritten formulas (72 formulas) 54% became the right LaTeX, 10% wrong LaTeX, 3% text, and a third stayed pictures. Hindi, Tamil and Telugu handwriting stays a picture: no free reader for it was found that works here.
- **Formulas in scans** stay pictures. So do tables in scans, because one wrong digit is easy to miss.
- **Slides** come out mostly as pictures, because their text stands inside drawings.
- **Tables without lines**, and cells that span rows or columns, may come out as text or as a picture.
- **The look** of the original (fonts, colours, exact spacing, page breaks) is not copied. The draft is an ordinary `article`.
- **Other scripts** than Latin, Devanagari and Greek letters in formulas are kept when the PDF stores them in order (Tamil, Bengali, Cyrillic and others), but are not read from scans. Chinese, Japanese, Korean, Arabic and Hebrew are shown boxed.

Nothing is dropped silently: each page of the draft starts with `% ==== Page N of M ====` and a `% Check:` comment for every note.

### How well it reads, 24 December 2026

| Files | Result |
| --- | --- |
| 706 PDFs from TeX Live's documentation, 6,875 pages: manuals, articles, theses, exams, slides, letters, in several languages | All converted, and every draft compiled. Of the 556 with at least 100 words, the median draft has 98% of the words `pdftotext` finds; 77% have at least 95%; 9% have less than 80%, which are slides and Chinese or Persian documents, shown as pictures. A file took 1.7 s in the middle, 95% took under 6 s, the slowest 56 s |
| Course outline and minutes made with a word processor | Headings, lists, tables, formulas and paragraphs came out |
| Formulas in five OpenType maths fonts and TeX's own | Sums, roots, matrices, cases, limits and fractions in exponents came back as LaTeX and were confirmed |
| 33 made photos and scans of three printed pages: flat, tilted by 4 and 11 degrees, upside down, sideways, dim, on a dark table at an angle, small, speckled | All read. Words found: English 87 to 93%, Hindi 90 to 99%, a two-column paper with many formulas 76 to 85% |
| PDFs of 68 to 174 pages, with the page limit raised, and a scan of 24 pages | Converted in 13 to 40 s, the scan in 100 s, in about 230 MB |

The words are counted without regard to their order. Every draft still has to be compared with the original. A scan can also be read wrongly without a mark, such as an *α* taken for an *a*.

The original on the left, the compiled draft on the right. All three pages were made for the tests:

| Word processor | Photo at an angle | Photo, Hindi |
| --- | --- | --- |
| ![A course outline and its draft](evidence/conversion-91-outline.png) | ![A photographed report and its draft](evidence/conversion-91-photo.png) | ![A photographed Hindi page and its draft](evidence/conversion-91-hindi.png) |

## Limits

| Setting | Default | Range | What it bounds |
| --- | --- | --- | --- |
| `CONVERSION_PILOT_ENABLED` | off | `true` | The whole pilot |
| `CONVERSION_PILOT_IMAGE` | unset | an image | The image the containers are made from; read by the compile service |
| `CONVERSION_PILOT_MAX_MB` | 20 | 1 to 50 | Size of the upload. Kept 1 MiB under `MAX_UPLOAD_SIZE`, so that the project ZIP with the original fits the project upload. The Institute's `MAX_UPLOAD_SIZE` is 50, so the limit there is the default, 20 MB |
| `CONVERSION_PILOT_MAX_PAGES` | 50 | 1 to 200 | Pages in a PDF |
| `CONVERSION_PILOT_MAX_PIXELS` | 500 000 000 | 1 M to 2000 M | Pixels of all the images in a file together, read from their headers before anything is decoded. One image may have 120 million |
| `CONVERSION_PILOT_TIMEOUT_SECONDS` | 300 | 30 to 1800 | Time for one file |
| `CONVERSION_PILOT_MAX_JOBS` | 2 | 1 to 16 | Files converted at once on the server; one more is refused with "Too many files are being converted right now" |
| `CONVERSION_PILOT_MEMORY_MB` | 1536 | 768 to 16384 | Memory of one container, its work directory included. No swap |
| `CONVERSION_PILOT_CPUS` | 2 | 1 to 8 | Processors of one container. When the server is busy, compiles get four times its share |
| `CONVERSION_PILOT_REVIEW_MINUTES` | 30 | 5 to 1440 | How long a finished draft, its original and its previews are kept for review |

Fixed: one running job per user; 30 uploads an hour per user; 64 processes, 256 MB for one file and 256 MB of output for a container; a page side of at most 4000 points (A0 is 3370).

`CONVERSION_PILOT_RECOGNIZER`, `CONVERSION_PILOT_RECOGNIZER_MEMORY_MB` and `CONVERSION_PILOT_PYTHON` are gone: a command that runs beside the app does not fit a worker that runs in a container.

## How a file is read

1. The upload is written to the app's upload folder with the size limit, then moved into a directory of the job's own (mode 0700). The web service does not open it.
2. The web service sends it to the compile service, `POST /convert/pdf-to-latex` on the loopback address. That service already starts a container for each compile, so the web service needs no access to Docker.
3. The compile service makes a container for this one file (`PdfToLatexSandbox.js`): no network; nothing mounted, so no Docker socket, project, setting or secret; the unprivileged user 65534 with every capability dropped and no new privileges; a read-only system with one work directory in memory from which nothing can be run; the seccomp profile of the compiles, which has no socket calls; and the limits above. The file goes in through standard input.
4. The worker prints its progress, page previews and result to standard output. The web service treats all of it as untrusted: frames, sizes and PNG headers are checked (`WorkerOutput.mjs`), text is escaped character by character, and formulas may use only the commands listed in `DraftText.mjs`, none of which can read a file, write one or define a command.
5. The container is removed when the worker ends, at the timeout, when it prints too much, when the user cancels or closes the dialog, and when the app stops. Containers that a crash left behind are removed at the next start.
6. The job's directory is deleted at once when a job is refused, fails or is cancelled. After a finished job it holds the original and the previews until Accept, Cancel, closing the dialog or the end of the review time.
7. Nothing in the module makes a project. A project is made only by the browser's ZIP upload after Accept.

## The review screen

1. **New project → PDF to LaTeX (pilot)**, under Import, opens the dialog. The item is only there when the pilot is on. The dialog states the size and page limits and what to expect.
2. A file of the wrong type or over the size limit is refused in the browser before it is sent. The dialog shows "Sending notes.pdf…", then "Converting notes.pdf…" with "Reading page 3 of 20", "Making page previews" and "Checking formulas" under it, while the browser asks for the job's state every second.
3. A refused or unavailable file gets its own message and "Nothing was kept and no project was made."
4. A draft opens the review. The left column shows each page of the original as an image ("Page N of the original"), followed by "What to check on page N". The right column is the draft in a text area labelled "LaTeX draft, which you can edit". The buttons stay at the bottom of the dialog while the review scrolls.
5. **Accept and create project** puts the edited draft as `main.tex` and the original as `original.pdf` (or `.jpg`, `.png`) into a ZIP in the browser and uploads it to `/project/new/upload`, the route of **New project → Upload project**. The project is named after the file. The job is then discarded and the project opens. If the upload fails, its message is shown and the draft stays, edits included.
6. **Copy** copies the draft as edited. Where the clipboard is not available, the draft is selected with a message to press Ctrl+C.
7. **Cancel**, or closing the dialog, discards the job: its directory is deleted and no project is made. Closing the dialog during a conversion removes the container.

Every string is in `services/web/locales/en.json` and `frontend/extracted-translations.json`, with `__appName__` for the site's name. Colours and spacing come from the design system's variables, such as `--content-secondary-themed` and `--bs-modal-bg`, as in the app's other dialogs. Every control is a native button, file input or text area in the dialog's focus trap. On a phone the dialog fills the screen, and the original, its notes and the draft are stacked.

**Requests through the Institute's proxy (#231).** The proxy refuses PUT and DELETE. Every JSON request goes through the `fetch-json` helpers: the job state with `getJSON`, and Cancel and discard with `deleteJSON`, which sends a POST with `?_method=DELETE` when `METHOD_OVERRIDE` is on. The two uploads, the file to convert and the project ZIP, are multipart POSTs with the same CSRF and `Accept` headers as **Upload project**. A test checks that the module's browser code sends no PUT or DELETE by other means. With the `fetch-json` and `MethodOverride` of the #231 branch (ef1869d) in place of this branch's, Cancel sent `POST /conversion-pilot/jobs/<id>?_method=DELETE`, the server routed it to the DELETE handler, and the review tests passed.

### Routes

All need a logged-in user, and a job is only visible to the user who uploaded it; anyone else gets 404.

| Route | Answer |
| --- | --- |
| `POST /conversion-pilot/jobs` (multipart, `qqfile`) | The job; 422 `too-large`, 409 `in-progress`, 503 `busy`, 429 at the rate limit |
| `GET /conversion-pilot/jobs/:id` | The job's state, how far it is, its notes and, when done, the draft |
| `GET /conversion-pilot/jobs/:id/pages/:page` | A page preview, PNG |
| `GET /conversion-pilot/jobs/:id/original` | The original of a photo |
| `DELETE /conversion-pilot/jobs/:id` | 204 once the request to the container is closed and the directory is gone |

Images are sent with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.

## Tests

| Command | What it covers |
| --- | --- |
| `bash services/web/modules/conversion-pilot/test/sandbox/check-image.sh IMAGE` | In a built image: the worker's 36 tests with the image's own programs (29 damaged, oversized, protected and awkward files; layout; formulas, and that wrong readings are not confirmed; scans and photos), then a conversion under the server's limits. `pi-image.yml` runs it before an image is published |
| `/usr/bin/python3 services/web/modules/conversion-pilot/worker/test_convert.py` | The same tests on their own. Those that need TeX are skipped without it |
| `yarn vitest run --project=Parallel modules/conversion-pilot` in `services/web` | Settings, checking the worker's output, escaping, the draft and forged results, the job manager against a stand-in compile service, the controller and the routes |
| `yarn vitest run --config vitest.config.unit.cjs test/unit/js/PdfToLatex` in `services/clsi` | The container's options, timeout, memory, output limit, cancel, cleanup, and the route |
| `yarn mocha …` with the two files in `modules/conversion-pilot/test/frontend` | The dialog, progress, every message, the review, Accept and Cancel |
| `test/sandbox/run_files.mjs` with files from `make_files.py` | A directory of files through the real job manager, compile service and Docker, and what is left behind. By hand, never against a server in use |
| `test/sandbox/run_probe.mjs` with an image that has `probe.py` in place of the worker | That code running in the container reaches nothing and that every limit holds. By hand |
| `doc/testing/fixtures/conversion-pilot-144.mjs` | The running app in a browser, on a disposable stack |

## What was not verified

- **The published image.** The checks ran in an Ubuntu 24.04 image with the same packages from Ubuntu's archive and TeX Live 2023, not in the image that CI builds on TeX Live's full scheme. `check-image.sh` in `pi-image.yml` closes this before the image is published.
- **The whole portal running.** The web module, the compile service and the containers ran together on one machine. The portal with its database, sign-in and pages did not, so the dialog was checked with its component tests only. `conversion-pilot-144.mjs` does this on a disposable stack.
- **The Institute's proxy and server.** An upload near 20 MB through the proxy, which the browser sends in parts, and the time and memory of a conversion on that machine.
- **Real Institute documents.** The PDFs were package manuals and examples from TeX Live's documentation, generated pages and the #105 fixtures.
