# Word import

Turns a Word document into a LaTeX project. `convert.py` is one program for one
file; it needs Python 3 and nothing else, no packages and no other programs.

    python3 -I convert.py INPUT.docx OUTPUT.zip REPORT.json [NAME]

`REPORT.json` is always written. It says either

    {"ok": true, "engine": "pdflatex" or "lualatex", "files": [...], "counts": {...},
     "items": [{"kind": "left-out" | "check" | "changed", "text": ..., "details": [...]}]}

or `{"ok": false, "code": ..., "message": ...}`, where the message is for the
person who chose the file. Exit status 1 means that the program itself failed.

## Where it runs

Never in the web app or in CLSI itself. CLSI (`app/js/WordImportManager.js`)
copies the file and this program into a new directory and runs it there in a
container of the compile image, as it runs a compile: no network, no
capabilities, not root, a read-only system, 768 MB of memory, one CPU, 64
processes and 90 seconds. What the program leaves is checked before it is used:
links are removed, the report has to have the shape above, the project may not
be larger than 50 MB. The directory is deleted at the end, also after an error.

The web app (`services/web/modules/word-import`) keeps the finished project for
up to an hour while the user reads the report. Only the user's yes makes a
project. The Word file itself is deleted as soon as it is converted.

## Turning it on and off

`ENABLE_WORD_IMPORT=true` for the server turns it on in both services. Any
other value, or none, turns it off: the menu has no entry and the routes do not
exist. Nothing else depends on it. `WORD_IMPORT_TIMEOUT_SECONDS` (90) and
`WORD_IMPORT_MAX_CONCURRENT` (2) set how long one file may take and how many
are converted at a time; the next ones wait for up to 45 seconds, then the user
is asked to try again.

It needs sandboxed compiles (`SANDBOXED_COMPILES=true`), and stays off without.

## What it takes

`.docx`, `.docm`, `.dotx` and `.dotm`, up to the upload limit of the site.
Macros are never run. Older `.doc` files, `.rtf`, OpenDocument, PDF, Excel and
PowerPoint files, files with a password and damaged files are refused with a
sentence that says what to do instead.

| Kept as | |
| --- | --- |
| Headings | `\chapter`, `\section` … with labels; typed numbers become LaTeX's own |
| Lists | `itemize`, `enumerate`, nested, with Word's kind of numbers |
| Tables | `tabular` and `longtable`, merged cells, borders, colours, widths, repeated headers |
| Pictures | PNG, JPEG as they are; GIF, BMP, TIFF to PNG; EMF, WMF to PDF; cropped, turned, with their description |
| Captions, cross-references | `\caption`, `\label`, `\ref`, `\eqref`, `\pageref`, also for references that were typed |
| Footnotes, endnotes, links | `\footnote`, `\endnote`, `\href` |
| Equations | Word's own, and those of Equation Editor 3 and MathType |
| Citations | Zotero, Mendeley, EndNote and Word's own sources, in `references.bib` |
| Drawings, SmartArt, flow charts | TikZ |
| Bar, line, pie, area and scatter charts | pgfplots |
| Page | size, margins, orientation, columns, headers, footers, page numbers, watermark, line spacing, font |
| Hindi and other scripts | LuaLaTeX with Unicode fonts; otherwise pdfLaTeX. Kruti Dev and DevLys become Unicode |

## What it can't do

- The pages don't break where Word breaks them. Text keeps its order, not its
  exact place: a text box stands where it is anchored.
- Text in an old Hindi font is only Latin letters to a computer. Kruti Dev and
  DevLys are turned into Unicode; Chanakya, Shusha and others are not, and the
  report says that such text has to be typed again.
- 3-D charts, page borders, embedded files and form fields are left out or
  become text. The report names them.
- A picture that is only linked is never fetched.

## Tests

    python3 services/clsi/word-import/test/test_convert.py
    COMPILE=1 python3 services/clsi/word-import/test/test_convert.py   # with TeX Live
    python3 services/clsi/word-import/test/samples.py FOLDER           # writes the samples

The samples are made by `test/samples.py`; nothing in them belongs to anyone.
Results on about two thousand Word files: `doc/testing/word-import-92.md`.
