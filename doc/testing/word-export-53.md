# Export as Word, HTML and Markdown (#53, #69, #135)

A project can be downloaded as a Word document, a web page or Markdown, from the
menu under the project name. The LaTeX project stays the original: this makes a copy
to read, comment on and edit. It cannot be turned back into the project.

## How it works

1. `GET /project/:id/download/conversion/:type` (web) needs read access to the project
   and allows five exports a minute for each project.
2. The compile service writes the project to a new folder and runs
   [Pandoc](https://pandoc.org) 3.9.0.2 there, in a container of its own from the
   compile image: no network, 1 processor, 1.5 GB of memory, 60 seconds, and the same
   system call rules as a compile. The folder is deleted afterwards. Nothing goes to
   another service.
3. `services/clsi/pandoc/export.lua` reads the LaTeX. Pandoc's own reader does most of
   the work; the script adds what was missing (below).

Pandoc is free software (GPL 2 or later), run as a program of its own. The deployment
installs the project's release file and checks its sum
(`deploy/pi/Dockerfile-texlive`).

## Switching it on and off

`ENABLE_PANDOC_CONVERSIONS=export` in `server.env` shows the three menu entries. Without
that line there are no entries and no addresses. `true` also adds the platform's own
import of Word and Markdown files. `PANDOC_IMAGE` names the image with Pandoc, which is
the compile image.

## What comes across

`services/clsi/test/pandoc/export_cases.py` has 130 small documents with what the Word
file must hold. CI runs them in the compile image, with the limits of the sandbox. On
24 December 2026 all 130 pass; Pandoc's own reader passes 76 of them.

| In the document | In the Word file |
| --- | --- |
| Headings, lists, footnotes, links, quotes, code, Hindi | As they are; headings keep their numbers, appendices their letters |
| Equations | Word equations that can be edited, with their numbers. Before, one with a label came out as LaTeX code |
| References to sections, figures, tables and equations | The number, as a link |
| Figures and tables | With "Figure 1:" and "Table 1:", counted as in the PDF (by chapter in a report) |
| PDF and EPS figures | As pictures of 200 dpi |
| TikZ, pgfplots, circuitikz | As pictures of 200 dpi. Before, they were left out without a word |
| Tables in `\resizebox`, `siunitx` columns, columns defined in the project | As tables. Before, they were lost or came out as text |
| Numbers after `\noindent`, `\newpage`, `\quad` and the like, and at the start of a cell in a centred `p{}` column | Kept. Before, pandoc took them for an argument and left them out |
| Cells over several rows in such a column | Kept. Before, their text was lost |
| `\cline{2-3}`, `\cmidrule(lr){2-3}` | Left out. Before, "2-3" stood as text in the first cell |
| `\cite` with BibTeX, biblatex or a list typed by hand | [1] or (Knuth 1984), after the style that the project uses, with the list of references |

The eight templates of the Institute were exported too. Thesis, project report,
assignment, lab report, CV and letter give a usable Word file.

## What does not

- Page layout: margins, columns, headers, page breaks and the place of figures. Word uses
  Pandoc's plain style.
- Title pages and forms that a class draws, such as the cover, declaration and
  certificate of the thesis class. The title and the author are there.
- Posters lose nearly everything, and slides become a plain list. Use the PDF.
- A command that a class or package defines and Pandoc does not know is left out with
  what is in its braces. Commands that the project defines with `\newcommand` work.
- Contents pages, lists of figures, indexes and glossaries. Word can make its own
  contents page from the headings.
- The exact form of a reference list in a journal's style: numbered styles get one
  numbered form, all others author and year.
- `algorithm` listings, and page numbers from `\pageref`.

If a chapter or picture is missing, or the LaTeX has a mistake that Pandoc cannot read
past, there is no file, and the editor says why. A drawing with a mistake is replaced by
a note that points to the PDF.

## Measured

| | |
| --- | --- |
| A page of text | 0.3 s |
| The thesis template | 0.5 s |
| 12 chapters, 1,152 equations, 96 tables, 48 drawings | 4.5 s on one processor |
| A drawing that never ends | Stopped after 25 s of processor time; the rest of the file is made |
| A document that never ends | Stopped at once by Pandoc, with a message |

## Not checked

- The file in Microsoft Word itself. It was opened in LibreOffice, where text, figures,
  tables and references are right. LibreOffice shows the alignment signs of an `align`
  as stray characters.
- The menu in a browser with a phone's width (#285).
