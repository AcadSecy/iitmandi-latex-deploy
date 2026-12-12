# PDF to LaTeX conversion pilot (#143, #144)

**Status:** Merged into `staging`, off by default. It has run in the published staging image on a disposable stack ([Running app, 11 December](#running-app-11-december)), but not on Institute staging yet; see [What was not verified](#what-was-not-verified). Keep it off until its workflow and fidelity pass there (#91).

A pilot user picks **New project → PDF to LaTeX (pilot)** and uploads a PDF. A bounded worker reads the PDF's text layer page by page with the #132 router, and the app builds an editable LaTeX draft from it. The user sees each page of the original beside the draft, with notes on what to check, and edits the draft. **Accept and create project** makes a project from the edited draft and the original through the existing ZIP upload. **Cancel** deletes the upload and the draft and makes nothing.

No recognizer is approved (#131), so scanned pages, image areas without a text layer, photos and handwriting are left out of the draft with a note. The worker can call a local recognizer that speaks #131's protocol, which is tested with a stub only.

## Turning it on

Set `CONVERSION_PILOT_ENABLED=true` in `variables.env` (or `deploy/server/server.env`) and restart the container. Without it, the module adds no routes, no menu item and no settings, and starts no process. The worker needs Python 3 and Poppler's command-line tools, which the server image already has (`server-ce/Dockerfile-base`).

The log says `conversion pilot enabled` at start. A value outside its range is logged as a warning and replaced by its default, so a typo cannot lift a limit.

## What can be converted

Results of the worker on the #105 fixtures, run on this branch with Poppler 24.02.0 and no recognizer. Times are for the whole worker run. Peak memory is the largest resident size of the worker or any Poppler tool it ran.

| Input | Fixture | Result | Notes the user sees | Time, peak memory |
| --- | --- | --- | --- | --- |
| PDF with a text layer | `two-column.pdf` (1 page) | Draft | Two columns read left then right; side-by-side lines; maths as loose symbols; characters without a Unicode mapping boxed; page number left out | 0.25 s, 24 MiB |
| PDF with text and scanned pages | `mixed-scan.pdf` (3 pages) | Draft of pages 1 and 3 | Page 2 is a scan: left out, with a commented `\includegraphics` of that page from the original. Page 3: 2 image areas without text left out. Maths as loose symbols; page numbers left out | 0.73 s, 24 MiB |
| PDF whose pages are all scans | Page 2 of `mixed-scan.pdf` on its own, cut out with `pdfseparate` | Nothing kept | "This file has no text layer: it is a scan or a photo…" (`needs-recognition`) | 0.32 s, 24 MiB |
| Photo, JPEG | `phone-photo.jpg` | Nothing kept | The same `needs-recognition` message | 0.07 s, 21 MiB |
| Photo or handwriting, PNG | `notes-flat.png`, `notes-e1.png` to `notes-e5.png` | Nothing kept | The same `needs-recognition` message | 0.06 to 0.08 s, 21 MiB |
| Encrypted PDF, with a user password or an owner password only | made by the tests | Refused (`encrypted`) | "This PDF is protected by a password or encryption…" | |
| Damaged PDF, PNG or JPEG, or an empty file | made by the tests | Refused (`malformed`) | "This file is damaged or is not a valid PDF, PNG or JPEG file…" | |
| Anything else | made by the tests | Refused (`unsupported-type`) | "Only PDF, PNG and JPEG files can be converted." | |

The type comes from the file's first bytes, never from its name. Both drafts above compile with pdfLaTeX (TeX Live 2023) without errors, as `main.tex` beside the original, as the project would have them.

The draft is plain text from the text layer, in reading order, with LaTeX's special characters escaped. Characters that pdfLaTeX with T1 encoding typesets are kept; common maths symbols and Greek letters become maths commands; anything else is shown boxed with `\unreadable{…}` and a note, never dropped silently. Each page starts with `% ==== Page N of M ====` and a `% Check:` comment for every note. Equations, tables and figures are not rebuilt: the notes ask the user to rewrite them from the original.

**With a recognizer.** When `CONVERSION_PILOT_RECOGNIZER` names one, scanned pages, image areas and photos are rendered as greyscale PNGs and sent to it. Its answer goes into a display equation with a note to check it. An answer that is empty, over 4000 characters, has unbalanced braces or contains commands such as `\input`, `\write`, `\def` or `\usepackage` is kept out of the document, in a comment only. Leave it unset until #131 approves a recognizer.

## Limits

| Setting | Default | Range | What it bounds |
| --- | --- | --- | --- |
| `CONVERSION_PILOT_ENABLED` | off | `true` | The whole pilot |
| `CONVERSION_PILOT_MAX_MB` | 10 | 1 to 50 | Size of the upload, refused by the upload handler before the worker starts. Lowered to 1 MiB under `MAX_UPLOAD_SIZE`, so the project ZIP with the original fits the project upload |
| `CONVERSION_PILOT_MAX_PAGES` | 10 | 1 to 50 | Pages in a PDF, checked before any page is read |
| `CONVERSION_PILOT_MAX_PIXELS` | 100 000 000 | 1 M to 500 M | Pixels of a photo, and of all the images in a PDF together, read from the photo's header or Poppler's image list before anything is decoded |
| `CONVERSION_PILOT_TIMEOUT_SECONDS` | 120 | 10 to 1800 | Wall time of one job; the worker's CPU limit is this plus 30 s |
| `CONVERSION_PILOT_MAX_JOBS` | 2 | 1 to 16 | Jobs running on the server at once; one more is refused with "Too many files are being converted right now" |
| `CONVERSION_PILOT_MEMORY_MB` | 1024 | 256 to 16384 | Address space of the worker and each Poppler tool |
| `CONVERSION_PILOT_REVIEW_MINUTES` | 30 | 5 to 1440 | How long a finished draft, its original and its previews are kept for review |
| `CONVERSION_PILOT_RECOGNIZER` | unset | JSON list of strings | Command line of a local recognizer (#131 protocol) |
| `CONVERSION_PILOT_RECOGNIZER_MEMORY_MB` | 4096 | 256 to 65536 | Address space of the recognizer |
| `CONVERSION_PILOT_PYTHON` | `python3` | | The Python that runs the worker |

Fixed limits:

- One running job per user. A second upload while one runs is refused, and starting a new job discards the user's finished one.
- 30 uploads an hour per user (rate limiter `conversion-pilot-upload`).
- A page side over 24 inches is refused (`page-too-large`). Every Poppler call has its own 30-second timeout (`tool-timeout`).
- Files the worker or Poppler writes: 256 MiB each. The worker's output: 8 MiB. Core dumps: none.
- Page previews: 1100 pixels on the longest side. Areas for a recognizer: 300 dpi, lower if over 10 megapixels.
- A recognizer gets 120 s to load, 30 s per image and 1 MiB per answer. When it fails or hangs, it is stopped and the remaining areas are left out with a note. The text still converts.

#71 proposed 10 MiB, 10 pages and one job per user, which are the defaults here. It also proposed 4 megapixels a page for rendered pages: previews here are under 1 megapixel, while areas for a recognizer may reach 10.

## How a job is isolated

1. The upload is written to the app's upload folder with the size limit, then moved into a new directory of the job's own, `/var/lib/overleaf/tmp/dumpFolder/conversion-pilot/job-*` (mode 0700). An upload that cannot start a job is deleted.
2. The worker runs as `python3 -I -B convert.py INPUT SCRATCH …` in its own process group. Its environment holds only `PATH`, `LANG`, `HOME` and `TMPDIR`, the last two set to the job's directory. It lowers its CPU priority and sets soft limits on memory, CPU time, file size and core dumps, which the Poppler tools it starts inherit.
3. An audit hook in the worker refuses every socket, so the worker cannot send a document anywhere. It uses the Python standard library and Poppler only; nothing is downloaded.
4. At the timeout, on Cancel and when the app stops, the worker's process group gets SIGTERM, then SIGKILL two seconds later. SIGTERM makes the worker kill the Poppler tool it is waiting for, which runs in a process group of its own.
5. The directory of a refused, unavailable, failed, timed-out or cancelled job is deleted at once. A finished job's directory holds the original and the page previews while the user reviews it, and is deleted on Accept, Cancel, closing the dialog, at the end of the review time, or when the app stops.
6. Jobs live in the web process's memory, as Server CE runs one web process. A restart forgets them. After a crash, the next start deletes job directories over an hour old.
7. Nothing in the module makes a project. A project is made only by the browser's ZIP upload after Accept.

This is less than the separate worker #71 proposed. The worker runs inside the app's container as the app's user, without a read-only root, a separate network namespace or a seccomp filter. The socket refusal covers the Python worker. Poppler's tools do not open network connections, and a recognizer is a separate process that the hook does not cover, so an approved recognizer must itself work offline.

## The review screen

1. **New project → PDF to LaTeX (pilot)**, under Import, opens the dialog. The item is only there when the pilot is on. The dialog states the size and page limits and that scans, photos and handwriting cannot be converted yet.
2. A file of the wrong type or over the size limit is refused in the browser before it is sent. The dialog shows "Sending notes.pdf…", then "Converting notes.pdf. This can take a minute…", while the browser asks for the job's state every second.
3. A refused or unavailable file gets its own message and "Nothing was kept and no project was made."
4. A draft opens the review. The left column shows each page of the original as an image ("Page N of the original"), followed by "What to check on page N". The right column is the draft in a text area labelled "LaTeX draft, which you can edit". The buttons stay at the bottom of the dialog while the review scrolls.
5. **Accept and create project** puts the edited draft as `main.tex` and the original as `original.pdf` (or `.jpg`, `.png`) into a ZIP in the browser and uploads it to `/project/new/upload`, the route of **New project → Upload project**. The project is named after the file. The job is then discarded and the project opens. If the upload fails, its message is shown and the draft stays, edits included.
6. **Copy** copies the draft as edited. Where the clipboard is not available, the draft is selected with a message to press Ctrl+C.
7. **Cancel**, or closing the dialog, discards the job: its directory is deleted and no project is made. Closing the dialog during a conversion stops the worker.

Every string is in `services/web/locales/en.json` and `frontend/extracted-translations.json`, with `__appName__` for the site's name. Colours and spacing come from the design system's variables, such as `--content-secondary-themed` and `--bs-modal-bg`, as in the app's other dialogs. Every control is a native button, file input or text area in the dialog's focus trap. On a phone the dialog fills the screen, and the original, its notes and the draft are stacked.

**Requests through the Institute's proxy (#231).** The proxy refuses PUT and DELETE. Every JSON request goes through the `fetch-json` helpers: the job state with `getJSON`, and Cancel and discard with `deleteJSON`, which sends a POST with `?_method=DELETE` when `METHOD_OVERRIDE` is on. The two uploads, the file to convert and the project ZIP, are multipart POSTs with the same CSRF and `Accept` headers as **Upload project**. A test checks that the module's browser code sends no PUT or DELETE by other means. With the `fetch-json` and `MethodOverride` of the #231 branch (ef1869d) in place of this branch's, Cancel sent `POST /conversion-pilot/jobs/<id>?_method=DELETE`, the server routed it to the DELETE handler, and the review tests passed.

### Routes

All need a logged-in user, and a job is only visible to the user who uploaded it; anyone else gets 404.

| Route | Answer |
| --- | --- |
| `POST /conversion-pilot/jobs` (multipart, `qqfile`) | The job; 422 `too-large`, 409 `in-progress`, 503 `busy`, 429 at the rate limit |
| `GET /conversion-pilot/jobs/:id` | The job's state, notes and, when done, the draft |
| `GET /conversion-pilot/jobs/:id/pages/:page` | A page preview, PNG |
| `GET /conversion-pilot/jobs/:id/original` | The original of a photo |
| `DELETE /conversion-pilot/jobs/:id` | 204 once the worker has stopped and the directory is gone |

Images are sent with `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff` and `Content-Security-Policy: default-src 'none'; sandbox`.

## Tests

Run from the repository root unless stated. CI runs all four in steps of their own (`.github/workflows/ci.yml`, after installing `poppler-utils`).

| Command | What it covers | Result on 10 December 2026 |
| --- | --- | --- |
| `python3 services/web/modules/conversion-pilot/worker/test_convert.py` | File types from the first bytes; size, page, page-size and pixel limits; damaged and encrypted files; limits reaching Poppler; no sockets; SIGTERM stopping a running Poppler tool; the #131 protocol with a stub recognizer, including errors, hangs and one that never gets ready; the fixtures | 18 tests OK with Python 3.13.18 and with 3.12 |
| `python3 doc/testing/fixtures/page-routing-132-test.py` | The #132 router, now inside the worker | 26 tests OK with Python 3.13.18 and with 3.12 |
| `yarn vitest run --project=Parallel modules/conversion-pilot` in `services/web` | Settings and their ranges (18); the draft: escaping, characters, notes, recognizer answers, compiling with pdfLaTeX (40); the job manager: one job per user, server limit, timeout, cancel, review time, shutdown, cleanup, and the real worker on the fixtures, encrypted and malformed PDFs, a timeout and a cancel during a Poppler call (24); the controller, which never makes a project (10); the routes, login, upload limit and rate limiter (5) | 97 tests passed, Node 24.22.3 |
| `yarn mocha --timeout 5000 --exit --extension js,jsx,mjs,ts,tsx --require test/frontend/bootstrap.js modules/conversion-pilot/test/frontend/conversion-review.test.tsx modules/conversion-pilot/test/frontend/conversion-menu.test.tsx` in `services/web`, with `NODE_ENV=test TZ=GMT` | The menu item only when the pilot is on; upload, conversion and review; Accept sending the edited draft and the original in the ZIP, checked byte by byte; Cancel and closing making nothing; refusals; copying; no PUT or DELETE outside `fetch-json` | 17 passing |

The pdfLaTeX compile test runs where `pdflatex` is on the path. CI's runner has TeX Live only inside the compile image, so the test is skipped there. Here it ran with TeX Live 2023.

Also run:

- CI's frontend test list together with these files: 255 passing. Two of its files, `slash-insert` and `table-cell-input`, could not load in the test copy described under [What was not verified](#what-was-not-verified) and were left out. "the welcome page is displayed" in `project-list-root.test.tsx` fails when it runs after `new-project-button.test.tsx`, with or without this branch's changes, and passes on its own.
- `tools/branding/rebrand-locales.mjs --check` and `tools/branding/rewrite-help-links.mjs --check`: no findings.
- `python3 deploy/server/test_deploy.py`: 23 tests OK.
- The main stylesheet and the module's, built with Sass and Bootstrap 5.3.7 as in CI.
- `yarn tsc --noEmit`: no error in a file this branch changes. The test copy reports 271 errors in other files.

### Success, cancel and timeout

A short script drove the module's `ConversionJobManager` with the real worker, Python and Poppler on `mixed-scan.pdf`, then listed the processes whose command line named the job's directory, and the directories left. Its output:

```text
== success: mixed-scan.pdf in 710 ms
{"status":"done","pages":["1: side-by-side, math-as-text, left-out","2: page-omitted","3: areas-omitted, math-as-text, left-out"],"draftCharacters":2699}
scratch while reviewing: 1 job directory with input, previews
discarded: true
scratch after discard: []
processes of the job: []
== cancel: Poppler tool running at cancel: 4955 4955 pdfinfo
cancelled: true in 13 ms
job afterwards: null
scratch after cancel: []
processes of the job: []
== timeout (0.3 s): settled 323 ms after start
{"status":"failed","code":"timeout"}
worker alive: false
scratch after timeout: []
processes of the job: []
== second upload by the same user while one runs: in-progress - upload kept: false
scratch after shutdown: []
```

The timeout was lowered to 0.3 s to fall inside the conversion; the setting's lowest value is 10 s. The refused second upload was deleted. The unit tests check the same cases on every run.

## Screenshots

The review of `mixed-scan.pdf` at 1366 × 900 and 390 × 844, at device scale factor 2:

| Laptop | Laptop, notes of pages 2 and 3 |
| --- | --- |
| ![The review: page 1 of the original beside the draft](evidence/issue144-review-desktop.png) | ![The note that page 2 is a scan left out of the draft](evidence/issue144-review-desktop-notes.png) |

| Phone | Phone, the draft |
| --- | --- |
| ![The review on a phone, with the buttons at the bottom](evidence/issue144-review-mobile.png) | ![The notes of page 3 and the draft on a phone](evidence/issue144-review-mobile-draft.png) |

These are not screenshots of a running app, which could not be started here. The real `ConversionModal` was rendered in the frontend test environment and taken through the upload and the conversion with a mocked server. The job it got was built by `buildDraft` from the real worker's output for `mixed-scan.pdf`, and the page images are the worker's real previews. That page was saved with the app's compiled stylesheet and the module's, and captured with Playwright 1.65.3 in Chrome for Testing 158, with every request off the machine blocked.

## Running app, 11 December

The pilot ran in the image CI published for `staging` at `aa8c2a5` (`ghcr.io/acadsecy/iitmandi-latex-server:aa8c2a555a830a1d9c8b56a28309f8246bd816c3`). It was on a disposable server-profile stack in a cloud container, with `CONVERSION_PILOT_ENABLED=true` and `METHOD_OVERRIDE=true`. The log said `conversion pilot enabled` with recognition off. [`fixtures/conversion-pilot-144.mjs`](fixtures/conversion-pilot-144.mjs) drove headless Chromium through Playwright, signed in as a stand-in directory account. It checks the job directories in the container after each step. All 23 checks passed ([results](evidence/issue144-app-aa8c2a5.json)).

| Step | Result |
| --- | --- |
| New project menu | "PDF to LaTeX (pilot)" opens "Convert a PDF to LaTeX (pilot)" |
| Convert `mixed-scan.pdf`, laptop | Review after 3.1 s, from pressing Convert, through the upload and the 1-second status checks. It showed all three pages of the original, with the note that page 2 is a scan left out of the draft. One job directory existed while reviewing |
| Edit and Accept | A line added at the top of the draft. Accept uploaded the ZIP through `POST /project/new/upload` and opened a new project `mixed-scan`, with `main.tex` and `original.pdf`. `main.tex` starts with the added line. Exactly one project was made and the job directory was gone |
| Compile the accepted project | `success`, with `output.pdf`. The draft of pages 1 and 3 sets on one page |
| Convert `two-column.pdf`, then Cancel | Draft after 2.1 s. Cancel sent `POST /conversion-pilot/jobs/<id>?_method=DELETE`, the server answered 204, the directory was gone and no project was made |
| Convert `mixed-scan.pdf` at 390 × 844, then close | Draft after 3.1 s, with Accept on screen at the bottom. Closing the dialog removed the job directory and made no project |
| `phone-photo.jpg` | Refused: "This file has no text layer: it is a scan or a photo…". Nothing was kept |

| Dialog | Review | Accepted project, compiled |
| --- | --- | --- |
| ![The pilot's dialog](evidence/issue144-app-1-dialog.png) | ![Page 1 of the original beside the draft](evidence/issue144-app-2-review.png) | ![The project made by Accept, with main.tex, original.pdf and the PDF](evidence/issue144-app-3-accepted-project.png) |

| Phone | Photo refused |
| --- | --- |
| ![The review on a phone, with Accept at the bottom](evidence/issue144-app-4-review-phone.png) | ![A photo refused as needing recognition](evidence/issue144-app-5-photo-refused.png) |

**Worker inside the server image.** The image has Python 3.12.3 and Poppler 24.02.0. The worker ran as `www-data`, the app's user, with the app's default limits (`--memory-mb 1024 --cpu-seconds 150`). The CPU was a 4-CPU Xeon at 2.30 GHz. Each file was run three times; times are wall time and memory is the peak resident size, from GNU `time`.

| File | Time | Peak memory |
| --- | --- | --- |
| `two-column.pdf` | 0.29 to 0.30 s | 25 MiB |
| `mixed-scan.pdf` | 1.22 to 1.25 s | 25 MiB |
| `phone-photo.jpg` | 0.06 s | 23 MiB |

`test_convert.py` also passed inside the image as `www-data`, with the #105 fixtures copied in: 18 tests OK, none skipped. Those tests cover the limits that reach Poppler, the refusal of sockets and stopping a running Poppler tool.

## What was not verified

- **Institute staging.** The pilot is off there, and it has not been turned on. The running app was checked in the published image instead ([Running app, 11 December](#running-app-11-december)). That covered the menu item and dialog, an upload through the app's nginx, a project made by Accept, the method override against the app and the worker's limits inside the image. Still not checked: an upload and the method override through the Institute's proxy, and the time and memory of a conversion on the Institute host. #143 and #144 ask for this evidence from staging.
- **Fidelity.** Only the #105 fixtures and synthetic test files were converted. Real Institute documents were not.
- **Recognition.** No recognizer is approved, so the recognizer path is tested with a stub that speaks the #131 protocol. Nothing was downloaded.
- **Dependencies.** The JavaScript tests ran in a copy of the repository whose dependencies were installed with five packages stubbed (`codemirror-emacs`, `codemirror-indentation-markers`, `codemirror-vim`, `dictionaries`, `fast-crc32c`), because their sources could not be fetched here. The pilot's code uses none of them. CI installs them all.
- **Lint.** The repository has no ESLint or Prettier configuration, and CI does not lint.
