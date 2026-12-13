# Feature survey of 13 December: checks in a running editor

Date: 13 December 2026. Covers the items of the 13 December feature survey that
are in #279: #246, #249, #252, #258, #260, #261, #262, #265 and #266.

## What was added

| Issue | Feature | Where |
| --- | --- | --- |
| #252 | Fold arrows on multi-line .bib entries | `languages/bibtex/bibtex-language.ts` |
| #246 | The `\ref` tooltip opens a label that is in another file | `command-tooltip/ref-tooltip.tsx` |
| #249 | A `\cite` tooltip with the entry's title, authors and year, and a button that opens the .bib entry | `command-tooltip/cite-tooltip.tsx` |
| #262 | Download one folder of a project as a ZIP | `Features/Downloads`, file tree menu |
| #258 | A "Whole document" switch in the file outline | `features/outline`, `outline-context.tsx` |
| #261 | Insert > Plot: a pgfplots figure from a function or a .csv file | `modules/insert-plot` |
| #266 | Insert > Commutative diagram: a tikz-cd grid editor | `modules/commutative-diagram` |
| #265 | Tidy indentation, from the command palette and the Format menu | `modules/tidy-indentation` |
| #260 | My snippets: personal LaTeX snippets with tab stops, kept on the server | `modules/my-snippets` |

## How it was run

- Server: the published `staging` image
  `ghcr.io/acadsecy/iitmandi-latex-server:c800eecf9597276403a072e20fb38e5ec4f892e6`
  (TeX Live 2026) on a disposable stack (Mongo replica set and Redis).
- Code from commit `12ebf15`, mounted into the image:
  - the production bundle;
  - `config/settings.defaults.js`, `app/src/router.mjs` and
    `app/src/Features/Downloads`;
  - the four new modules (`insert-plot`, `commutative-diagram`,
    `tidy-indentation`, `my-snippets`).
- Two throwaway local accounts: an admin who runs the checks, and a second
  user for the access checks.
- Headless Chromium through Playwright.

Each script prints `PASS` or `FAIL` per check, exits non-zero on a failure,
writes `results.json` and screenshots to the output folder, and deletes what it
created:

```
CHECK_PASSWORD=... node fixtures/feature-survey-13dec/source-editor.mjs <base> <login> <outdir>
CHECK_PASSWORD=... CHECK_OTHER_LOGIN=... CHECK_OTHER_PASSWORD=... \
  node fixtures/feature-survey-13dec/files-and-projects.mjs <base> <login> <outdir>
CHECK_PASSWORD=... node fixtures/feature-survey-13dec/insert-tools.mjs <base> <login> <outdir>
CHECK_PASSWORD=... SECOND_LOGIN=... SECOND_PASSWORD=... \
  node fixtures/feature-survey-13dec/snippets-and-tidy.mjs <base> <login> <outdir>
```

## Results: 56 of 56

All four scripts ran on the final bundle. The results are in
[evidence/feature-survey-13dec-results.json](evidence/feature-survey-13dec-results.json).

### Source editor: 12 of 12 (#246, #249, #252, #258)

| Check | Result |
| --- | --- |
| `\ref{fig:x}` in `main.tex`, label in `chapters/two.tex`, Go to target | Opens `chapters/two.tex` with `fig:x` selected |
| `\ref{nope}`, Go to target | "Label not found in any file"; stays in `main.tex` |
| Cursor on `knuth1984` in `\cite{knuth1984,lamport1994}` | Tooltip: Literate Programming, Donald E. Knuth, 1984 |
| Cursor on `lamport1994` in the same `\cite` | Shows the Lamport entry, the key under the cursor |
| Open entry in refs.bib | Opens `refs.bib` with the cursor on `@book{knuth1984,` |
| `refs.bib` with two multi-line entries and a one-line `@misc` | Two fold arrows; a click folds the first entry |
| File outline of `main.tex` | Only "Introduction" |
| Whole document switched on | Introduction, Results, Details, in that order |
| Click "Details" | Opens `chapters/two.tex` on `\subsection{Details}` |
| Console | No errors |

### Folder download: 7 of 7 (#262)

| Check | Result |
| --- | --- |
| Right-click `figures`, Download | `files_and_projects-figures.zip` with exactly `figures/a.png` and `figures/b.png` |
| Folder `fig` | `fig/x.png` only, nothing from `figures/` |
| A signed-in non-member | 403 for the folder ZIP, the same as for the project ZIP |
| A read-only collaborator | Can download the folder (200, same two files) |
| Console | No errors |

### Plot and diagram: 13 of 13 (#261, #266)

| Check | Result |
| --- | --- |
| Insert > Plot, `x^2` on -2 to 2 | `\addplot[blue, thick, domain=-2:2, samples=100] {x^2};` in a figure |
| Preamble | `\usepackage{pgfplots}` and `\pgfplotsset{compat=1.18}`, once, also after a second plot |
| Plot from an uploaded `data.csv` | `\addplot table[x=t, y=v, col sep=comma]{data.csv};` |
| Insert > Commutative diagram: from A, an arrow right to B labelled f and a hook arrow down labelled g | `A \arrow[r, "f"] \arrow[d, hook, "g"'] & B \\` in a `tikzcd`; `\usepackage{tikz-cd}` once |
| Network while the dialogs were open | No requests to other hosts |
| Compile | Success, no LaTeX errors, and pgfplots is not in backwards compatibility mode |
| Console | No errors |

### Tidy indentation and My snippets: 24 of 24 (#265, #260)

| Check | Result |
| --- | --- |
| Format menu and command palette | Both open "Tidy indentation" |
| The preview | 22 changed lines, before and after; the document is unchanged until Apply |
| Apply | Only whitespace at line starts changed; the verbatim block is byte for byte the same; the nested itemize is one step further in |
| Compile before and after | Same page count (1) and word count (18) |
| One Undo | The original text, exactly |
| My snippets, new `\myfig` with `${1:caption}` and `${2:file}` | Saved on the server as typed |
| Typing `\myf`, in this project and in another after a reload | `\myfig` is offered; accepting it inserts the body with "caption" selected |
| Slash menu | `\myfig` under "My snippets" |
| A second user | Empty list; PUT and DELETE on the first user's snippet answer 404; no `\myfig` offered |
| Console and requests | No errors apart from the second user's two intended 404s |

## Found and fixed during the check

- **The new commands were missing from the command palette.** The palette
  shows only the command ids listed in `use-command-registry-source.tsx`. Insert
  plot, Commutative diagram, Tidy indentation and My snippets are now listed.
- **"New snippet" showed "Give the snippet a name." straight away.** React
  reused the clicked button as the Save button, so the same click submitted the
  empty form. The two button groups in the dialog's footer now have keys.
- **The folder ZIP tests did not run in CI.** The backend step lists its test
  files; `ProjectFolderZip.test.mjs` is now listed.

## Limits worth knowing

- **Tooltips are in the visual editor only.** The `\ref` and `\cite` tooltips
  use the command tooltip, which upstream adds in the visual editor only. In
  the code editor the cursor in `\ref{...}` shows no tooltip.
- **Snippets with literal `${`:** a body with `${…}` written as LaTeX (for
  example `${}^{14}$C`) is read as a tab stop.
- **Tidy indentation and `\obeyspaces`:** an environment that makes leading
  spaces matter, if it is not named like verbatim or code, would be
  re-indented.
- **Checked with TeX Live 2026**, the image's version.

## Screenshots

| `\ref` tooltip | Opened in the other file |
| --- | --- |
| ![](evidence/feature-survey-13dec-ref-tooltip.png) | ![](evidence/feature-survey-13dec-ref-opened-other-file.png) |

| `\cite` tooltip | .bib folding |
| --- | --- |
| ![](evidence/feature-survey-13dec-cite-tooltip.png) | ![](evidence/feature-survey-13dec-bib-folded.png) |

| Whole-document outline | Folder download |
| --- | --- |
| ![](evidence/feature-survey-13dec-whole-document-outline.png) | ![](evidence/feature-survey-13dec-folder-download-menu.png) |

| Insert plot (function) | Insert plot (data file) |
| --- | --- |
| ![](evidence/feature-survey-13dec-plot-function.png) | ![](evidence/feature-survey-13dec-plot-data-file.png) |

| Commutative diagram | Compiled |
| --- | --- |
| ![](evidence/feature-survey-13dec-commutative-diagram.png) | ![](evidence/feature-survey-13dec-plot-and-diagram-compiled.png) |

| Tidy indentation preview | Applied |
| --- | --- |
| ![](evidence/feature-survey-13dec-tidy-preview.png) | ![](evidence/feature-survey-13dec-tidy-applied.png) |

| New snippet | `\myf` completion | Slash menu |
| --- | --- | --- |
| ![](evidence/feature-survey-13dec-snippet-new.png) | ![](evidence/feature-survey-13dec-snippet-completion.png) | ![](evidence/feature-survey-13dec-snippet-slash-menu.png) |
