# New editor features: checks in a running editor

Date: 11 December 2026.

## What was added

| Feature | Where | Code |
| --- | --- | --- |
| Replace all in project search | Search tab, Replace field | `modules/full-project-search` |
| File name filter | Above the file tree | `frontend/js/features/file-tree` |
| Download for arXiv (sources and the compiled `.bbl`) | Recompile menu, File > Download, command palette | `modules/arxiv-export` |
| Slash menu blocks and a label picker | Type `/` on an empty line | `modules/slash-insert` |
| Focus mode, command palette, chat edit and delete, word count without compiling | Already in the code; switched on in `splitTestOverrides` | `config/settings.defaults.js` |

## How it was run

- Server: the published `staging` image
  `ghcr.io/acadsecy/iitmandi-latex-server:aa8c2a555a830a1d9c8b56a28309f8246bd816c3`
  on a disposable stack (Mongo replica set and Redis), signed in as a throwaway
  local admin.
- Frontend: the production bundle built from this branch, mounted over the
  image's `public` folder.
- For the arXiv download only: `modules/arxiv-export` and this branch's
  `config/settings.defaults.js` mounted into the image, since the image has
  neither.
- Headless Chromium through Playwright.

To run them again (each script prints `PASS` or `FAIL` per check, and writes
`results.json` and screenshots to the output folder):

```
CHECK_PASSWORD=... node fixtures/editor-features/replace-and-filter.mjs <base> <login> <outdir>
CHECK_PASSWORD=... node fixtures/editor-features/arxiv-download.mjs <base> <login> <outdir>
CHECK_PASSWORD=... node fixtures/editor-features/editor-ui.mjs <base> <login> <project id from arxiv-download> <outdir>
```

The scripts upload the test projects in `fixtures/editor-features/projects/`.

## Results

### Replace all and the file filter: 17 of 17

`evidence/editor-features-replace-and-filter.json`

- Filter: "tex" shows the `.tex` files and their folder only, ignores case,
  says when nothing matches, and Escape clears it.
- Replace all ("colour" to "color", 7 matches in 4 files):
  - the confirmation counts the matches, and nothing changes before it is
    confirmed;
  - a dialog blocks the editor while the files are changed, and closes when
    done;
  - searching again finds nothing;
  - the open file changes in the editor;
  - a second browser with another of the files open receives the change
    live;
  - the server copy of all four files changes;
  - one undo restores the open file.
- In Reviewing mode, the confirmation says the replacements are tracked, and a
  file that was not open shows them as tracked changes.

### Download for arXiv: 9 of 9

`evidence/editor-features-arxiv-download.json`

- The project's main file is `paper/main.tex`, with a BibTeX bibliography.
- With the build of a compile, the ZIP has the sources and `paper/main.bbl`,
  which is the compiled bibliography (`\begin{thebibliography}`).
- Without a build, the ZIP has the sources only.
- A build the compile server no longer has gets 409 with a message to
  recompile. A malformed build id gets 400. Signed out, the request is
  redirected to the login page.
- The project upload already drops `.aux`, `.log` and `.bbl` files
  (`fileIgnorePattern`), so the stale copies in the test project never reach
  the project. The module also leaves out `.aux`, `.log` and similar files,
  for projects that have them from before.

### In the editor: 10 of 10

`evidence/editor-features-editor-ui.json`

- Recompile menu > Download for arXiv downloads the ZIP with `paper/main.bbl`.
- File > Download lists it.
- Ctrl+P opens the command palette, and "arxiv" finds
  "File: Download for arXiv (.zip)".
- Ctrl+Shift+M hides the panels around the editor, and brings them back.
- File > Word count shows the counts with no request to `/wordcount`.
- The slash menu lists Section, Subsection, Bullet list, Numbered list,
  Numbered equation, Footnote, Code listing and Reference.
- Numbered equation inserts an `equation` with a `\label`.
- `/ref` lists the label under "Equation", and picking it inserts
  `\ref{eq:placeholder}`. One undo takes the line back to `/ref`.

### Unit and component tests

- Replace all and the filter: 31 passing; two Cypress specs added to the
  component test step.
- arXiv module: 23 backend tests and 6 frontend tests passing.
- Slash menu: 108 passing.
- Feature flags: 8 backend and 15 frontend tests passing.

All of them are in `.github/workflows/ci.yml`.

## Limits worth knowing

- **Labels in `/ref`** come from the server about 2 seconds after the last
  edit, as they do for `\ref{}` completion.
- **The compile server keeps a build's output** for about 90 minutes, or the
  last two builds. After that, Download for arXiv answers with a message to
  recompile.
- **Ctrl+P** opens the command palette instead of the browser's print dialog.
- **Chat edit and delete** check that the user wrote the message. The edit
  route has no rate limit of its own.
- **The compile timer** is left off. The compile button already shows the
  time, and the flag is not passed to the browser.

## Screenshots

| Filter | Replace all confirmation |
| --- | --- |
| ![Filter "tex"](evidence/editor-features-filter.png) | ![Replace 7 results in 4 files?](evidence/editor-features-replace-confirm.png) |

| Tracked replacements in a file that was not open | Download for arXiv in the Recompile menu |
| --- | --- |
| ![hue as tracked insertions](evidence/editor-features-replace-tracked.png) | ![Recompile menu](evidence/editor-features-arxiv-recompile-menu.png) |

| Slash menu | `/ref` label picker |
| --- | --- |
| ![Slash menu](evidence/editor-features-slash-menu.png) | ![Equation label](evidence/editor-features-slash-ref-picker.png) |

| Command palette | Focus mode |
| --- | --- |
| ![Command palette](evidence/editor-features-command-palette.png) | ![Focus mode](evidence/editor-features-focus-mode.png) |
