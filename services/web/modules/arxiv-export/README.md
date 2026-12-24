# Download for arXiv

arXiv compiles a submission from its LaTeX sources but runs neither BibTeX,
Biber nor MakeIndex, so a paper with a bibliography, an index, a glossary or a
list of symbols must bring the files they made, named after the main `.tex`
file. This module adds a download that gives exactly that: a ZIP of the
project's sources plus those files from the latest successful compile.

## Where users find it

- In the menu beside **Recompile** (`pdfCompileMenuItems` slot):
  **Download for arXiv (.zip)**.
- In the command palette, and in **File › Download** once the menu bar lists
  the `download-for-arxiv` command (`menubarExtraComponents` slot).

When the latest successful compile made a `.bbl`, the download starts at once.
When it made none (no bibliography, no compile yet, or the latest compile
failed), the editor says so and offers **Download without .bbl**, which gives
the sources, with the index or glossary of that compile if it made one.

## What the ZIP holds

- Every document and file of the project, at the same paths as in the source
  ZIP (**Download as source (.zip)**).
- The compiled `.bbl` next to the main file of that compile, with its base
  name: `main.tex` gets `main.bbl`, `paper/thesis.tex` gets
  `paper/thesis.bbl`. When the compile used another main file than the
  project's (an open file with its own `\documentclass`), the `.bbl` is named
  after that file. An uploaded `.bbl` of the same name is replaced.
- The other bibliographies, indexes, glossaries and lists of symbols that the
  compile made (`chapter1.bbl` of `chapterbib`, `main.ind`, `main.gls`, ...),
  where LaTeX looks for them from the main file's folder. They are the files
  that `output.fls`, LaTeX's list of the files it read, names in the compile's
  output.
- Not: LaTeX, BibTeX and Biber run files that were uploaded with the sources
  (`.aux`, `.bcf`, `.blg`, `.fdb_latexmk`, `.fls`, `.lof`, `.log`, `.lot`,
  `.run.xml`, `.synctex*`, `.toc`). arXiv makes its own. Other `.bbl` files
  (for example from `bibunits`) stay.

The documents are flushed from the editors first, as for the source ZIP, so
the ZIP holds what the editors show. Compile before downloading: the `.bbl` is
the one of the latest compile, not of later edits.

## Endpoint

`GET /project/:Project_id/download/arxiv`

| Query          | Meaning                                                          |
| -------------- | ---------------------------------------------------------------- |
| `buildId`      | The compile whose files to add. Without it: sources only.        |
| `clsiserverid` | The compile server of that build, if there are several.          |
| `rootDocId`    | The main document of that compile, if not the project's.         |

- Same checks as the source ZIP: `ensureUserCanReadProject`, and a rate limit
  of 10 downloads a minute per project (`arxiv-zip-download`).
- The ZIP only holds entries of the project's own file tree, and files of the
  build that its `output.fls` names (latexmk runs with `-jobname=output`), by
  a path inside the compile's folder; nothing in the request is used as a path. `buildId`, `clsiserverid` and
  `rootDocId` are validated, and `rootDocId` must name a document of the
  project.
- **409** (plain text) when the compile server no longer has that build (it
  keeps output for about 90 minutes and for the last two builds), or when the
  main document of the compile is gone. The browser shows the message in the
  tab the download opened; recompiling and downloading again fixes both.
- A file that cannot be read fails the download, rather than giving a ZIP
  that would fail on arXiv without saying why.

## Code

- `app/src/ArxivExport.mjs`: finding and naming the compiled files, choosing
  the entries, fetching the files from the compile server, streaming the ZIP.
- `app/src/ArxivExportController.mjs`, `app/src/ArxivExportRouter.mjs`: the
  endpoint.
- `frontend/js/hooks/use-arxiv-download.ts`: picks the `.bbl` of the latest
  successful compile and starts the download, or asks first.
- `frontend/js/components/`: the menu item and the command.

## Tests

```sh
yarn vitest run --project=Parallel modules/arxiv-export
NODE_ENV=test TZ=GMT yarn mocha --timeout 5000 --exit \
  --extension js,jsx,mjs,ts,tsx --require test/frontend/bootstrap.js \
  modules/arxiv-export/test/frontend/arxiv-download.test.tsx
```
