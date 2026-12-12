# More editor features: checks in a running editor

Date: 12 December 2026. Follows [editor-features.md](editor-features.md).

## What was added

| Feature | Where | Code |
| --- | --- | --- |
| Turn cells pasted from a spreadsheet into a table | Paste into a `.tex` file, then "Convert to table" | `modules/paste-table` |
| Upload a pasted image and insert a figure | Paste an image into a `.tex` file (Code mode) | `modules/paste-image` |
| Tidy .bib file: sort entries, remove duplicates | Command palette (Ctrl+P) while a `.bib` file is open | `modules/bib-tidy` |
| Visual equation editor | Toolbar "Equation editor", Insert menu, `/` menu | `modules/equation-editor` |
| Alt text for figures | Insert figure dialog, "Alt text" field | `frontend/js/features/source-editor` |
| Accessible PDF: add `\DocumentMetadata` for a tagged PDF | Insert > Accessible PDF, command palette | `modules/accessible-pdf` |
| `/ref` filters labels by the letters typed after it | Type `/referencefig` on an empty line | `modules/slash-insert` |

## How it was run

- Server: the published `staging` image
  `ghcr.io/acadsecy/iitmandi-latex-server:aa8c2a555a830a1d9c8b56a28309f8246bd816c3`
  (TeX Live 2026) on a disposable stack (Mongo replica set and Redis), signed
  in as a throwaway local admin.
- Frontend: the production bundle built from this branch, mounted over the
  image's `public` folder.
- `modules/equation-editor` and this branch's `config/settings.defaults.js`
  mounted into the image, since the image has neither. The other modules are
  frontend only and come in the bundle.
- Headless Chromium through Playwright.

To run it again (it prints `PASS` or `FAIL` per check and exits non-zero on
a failure, and writes `results.json`, the compiled PDF and screenshots to the
output folder):

```
CHECK_PASSWORD=... node fixtures/editor-features/new-features.mjs <base> <login> <outdir>
```

The script uploads `fixtures/editor-features/projects/new-features-project/`
(a figure labelled `fig:plot`, two citations, and a `.bib` file with the
entries out of order and one duplicated), works in it, compiles it and deletes
it.

## Results

### In the editor: 17 of 17

| Check | Result |
| --- | --- |
| Paste `Name⇥Marks / Asha⇥91 / Ravi⇥87` | The cells stay as text and "Pasted cells as text. Convert to a LaTeX table?" appears |
| Convert to table | `table` and `tabular{l r}` with a `\hline` under the header, an empty `\caption{}` and `\label{tab:}`; the number column is right-aligned |
| Paste a PNG | Uploaded as `figures/pasted-20261212-083433.png` (200); a `figure` with `\includegraphics[width=\linewidth]{…}` and `\label{fig:pasted-20261212-083433}` is inserted; the file tree shows `figures` |
| Equation editor | Opens with the visual field and the LaTeX box; `E = mc^2 + \frac{a}{b}` typed in the box shows in the field; Insert writes `\(E = mc^2 + \frac{a}{b}\)` at the cursor |
| Alt text `A frog {sitting` | Refused: "Every { in the alt text needs a matching }." The dialog stays open and the document does not change |
| Alt text `A green frog, 50% {sitting} on a [leaf]` | Inserted as `alt={A green frog, 50\% {sitting} on a \lbrack{}leaf\rbrack{}}` |
| Insert > Accessible PDF > Add to the main document | `\DocumentMetadata{lang=en, pdfversion=2.0, pdfstandard=ua-2, tagging=on}` becomes line 1, above `\documentclass` |
| The same again | "The main document already has a \DocumentMetadata line, so nothing was added." Still one line |
| Recompile | Success with all of the above; no `!` errors in the log |
| The PDF | PDF 2.0 with a `/StructTreeRoot`; the figure's `/Alt` is "A green frog, 50% sitting on a [leaf]" |
| Ctrl+P, "tidy", Enter on `refs.bib` | "Sorted 2 entries, removed 1 duplicate"; `knuth1984` now comes before `lamport1994`, once |
| `/referencefig` on an empty line | Lists only the `fig:` labels (`fig:plot` and the two added above), under "Figure"; `sec:results` is not offered |
| Console | No errors |

### The earlier features, on the same bundle

The three scripts of [editor-features.md](editor-features.md) ran again on
this bundle, to see that nothing above broke them: Replace all and the file
filter 17 of 17, Download for arXiv 9 of 9, and in the editor 10 of 10. The
slash menu now also lists "Equation editor".

### Again after the rebase onto `staging`

After #238 (the handwriting panel), #239 and #240 were merged, this work was
rebased onto `staging` at `60be569`. All four scripts then ran again, from
23:10 UTC on 12 December:

- Server: the published image
  `ghcr.io/acadsecy/iitmandi-latex-server:60be5699cbfba587af05bbab805e714377ed0dfe`.
  It already has #236 and the handwriting module.
- Mounted from commit `abd5f6f`: the production bundle, the changed modules
  (`equation-editor`, `arxiv-export`, `github-sync` and `slash-insert`) and
  `config/settings.defaults.js`.

| Script | Result |
| --- | --- |
| `new-features.mjs` | 17 of 17 |
| `replace-and-filter.mjs` | 17 of 17 |
| `arxiv-download.mjs` | 9 of 9 |
| `editor-ui.mjs` | 10 of 10 |

The results are in
[evidence/editor-features-after-rebase-results.json](evidence/editor-features-after-rebase-results.json).

### Unit and component tests

- Paste table: 72 passing.
- Paste image: 18 passing.
- Tidy .bib: 36 passing.
- Equation editor: 25 passing.
- Accessible PDF: 16 passing.
- Figure alt text: 34 passing.
- Slash menu, with the `/ref` filter: 114 passing.

All of them are in `.github/workflows/ci.yml`. The figure dialog Cypress spec
(`codemirror-editor-figure-modal.spec.tsx`) runs with `cypress_only`.

## Fixed during the check

- The Accessible PDF dialog showed the `\DocumentMetadata` line in one row
  that ran past the edge of the dialog, so the end of it could only be seen
  by scrolling. It now wraps.

## Limits worth knowing

- **A figure without alt text** gets its file name as alt text in a tagged
  PDF (`frog.png`, `figures/pasted-….png` above), and a screen reader reads
  that out. The Accessible PDF dialog says to give every figure alt text.
- **Braces in alt text** group, as elsewhere in LaTeX: `{sitting}` reads as
  "sitting" in the PDF. `%`, `#` and `$` are escaped, and `[` and `]` are
  written as `\lbrack{}` and `\rbrack{}` so that they do not end the option
  list.
- **Tagging** was checked with TeX Live 2026, the version in the server
  image. Some packages do not support tagging yet; the dialog says to remove
  the line if the compile then fails.
- **Tidy .bib file** is in the command palette, not the File menu. It is
  greyed out unless a `.bib` file is open and the user can edit it.
- **Pasted images** are handled in `.tex` files in Code mode. Each one is a
  new file in `figures/`, named by the time of the paste.
- **The equation editor** inserts at the cursor. Inline `\( … \)` is the
  default; "Display" gives `\[ … \]`.

## Screenshots

| Paste cells | Convert to table |
| --- | --- |
| ![Convert to table offer](evidence/new-editor-features-paste-table-offer.png) | ![The table](evidence/new-editor-features-paste-table-converted.png) |

| Paste an image | Equation editor |
| --- | --- |
| ![Pasted figure](evidence/new-editor-features-paste-image.png) | ![Equation editor](evidence/new-editor-features-equation-editor.png) |

| Alt text | Unbalanced brace refused |
| --- | --- |
| ![Alt text field](evidence/new-editor-features-figure-alt-text.png) | ![Every { needs a matching }](evidence/new-editor-features-figure-alt-text-unbalanced.png) |

| Accessible PDF | Tidy .bib file |
| --- | --- |
| ![Accessible PDF dialog](evidence/new-editor-features-accessible-pdf.png) | ![Sorted 2 entries, removed 1 duplicate](evidence/new-editor-features-tidy-bib.png) |

| `/referencefig` |
| --- |
| ![Only fig: labels](evidence/new-editor-features-ref-filter.png) |
