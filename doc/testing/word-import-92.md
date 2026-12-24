# Word files as LaTeX projects (#92, #46, #107, #198)

24 December 2026. What was tried, with which files, and what came out. What the
import does and how it is isolated is in
[`services/clsi/word-import/README.md`](../../services/clsi/word-import/README.md).

Tested on staging `d26b789` with these changes, on one amd64 machine with four
cores: every service of the app, nginx with the repository's configuration,
sandboxed compiles in Docker with the image that `deploy/iitmandi/texlive`
builds (TeX Live 2026). Two things differ from the server: MongoDB is 4.4, which
does not take three index changes of the migrations, and sign-in was local. The
Institute server itself was not touched.

## Decision (#46)

Go, with a converter of our own instead of Pandoc. Pandoc keeps the text, but
drops what an office or a thesis depends on: page size and margins, headers and
footers, the look of tables, cross-references that follow their numbers, old
equations, drawings and charts. It also needs an image of its own on the
server. The converter here is Python's standard library and runs in the image
that already compiles documents. Nothing is sent to another service.

Every fourth file of the first set below, converted with both (Pandoc 3.1.3,
`pandoc -s FILE -o main.tex --extract-media=.`, compiled with the engine that
suits the file):

| 485 files | Pandoc | This import |
| --- | --- | --- |
| A PDF comes out | 465 | 485 |
| Compiles without a LaTeX error | 433 | 485 |
| At least 98% of the words kept (383 files with text) | 300 | 365 |

Most of Pandoc's errors are pictures in Word's own formats (WMF, EMF, GIF, TIFF)
and footnotes or links inside tables.

"Words kept" compares the words that Word would print (body, footnotes and
endnotes that are used, without deleted and hidden text) with the words of the
PDF. It says nothing about looks.

## Files

| Set | Files | Imported | Refused with a reason | Crashes |
| --- | --- | --- | --- | --- |
| First set | 2,083 | 1,932 | 151 | 0 |
| Second set | 1,148 | 1,065 | 83 | 0 |

- **First set:** the Word files that LibreOffice 24.2.2 and Apache POI 4.0.1
  test themselves with, from Ubuntu's source packages. Many were made to break
  a word processor. The converter was improved on this set, so its result is
  the better one.
- **Second set:** not looked at before the converter was finished. The Word
  files in the packages of python-docx, docx-revisions, pydocx, docx2html,
  mammoth, mat2, officer and others, and `.doc`, `.rtf` and `.odt` documents from
  the same source packages, saved as `.docx` by LibreOffice: letters, forms,
  papers, manuals, minutes.

None of these files is in the repository. They belong to those projects.

| | First set | Second set |
| --- | --- | --- |
| Imported projects that compile | 1,932 of 1,932 | 1,065 of 1,065 |
| … without a LaTeX error | 1,932 | 1,065 |
| Words of the Word file that are in the PDF | 99.4% of 202,737 | 99.1% of 367,790 |
| Files that keep at least 98% of their words | 1,421 of 1,494 with text | 835 of 881 with text |
| Longest conversion, most memory | 1.1 s, 66 MB | 3.1 s, 77 MB |

At its first try the second set gave 1,064 PDFs, 1,060 of them without an error.
What it showed was fixed before the numbers above: Punjabi, Gujarati, Odia,
Japanese and Korean letters without a font, a bracket after a line break, a
comment in the last cell of a row, Greek letters in program code, prose in a
typewriter font, and words on the arrows of a flow chart.

The refusals are right: 213 files hold no text and no picture, 9 are damaged, 7
have a password, 2 are OpenDocument, 2 are no Word documents and 1 is an old
`.doc` with the wrong name.

What is still lost, from reading the files with the lowest numbers: page numbers
and lines of a Word table of contents that LaTeX makes anew; a bibliography that
is printed again from the citation manager's records in another form; words that
run beyond the page because they have no place to break (a line of 200 letters);
text of a table inside a paragraph, which Word does not allow either.

## Through the portal

`deploy/pi/smoke-test.py`, which CI runs on every image, now also imports a
Word file. On the copy of the portal it passes completely (26 steps), the
earlier ones included: log in, project from the example, compile, sandbox.

164 files of the second set also went the whole way through the portal, as a
browser sends them: upload, review, create, compile, download the PDF. 148 became
projects with a PDF, one of them with the bracket error that is fixed now, and 16
were refused with a reason (14 of them empty).

What was tried on purpose:

| Tried | Result |
| --- | --- |
| Old `.doc`, `.rtf`, PDF, Excel file, plain text, empty file | Refused, each with what to do instead |
| Half a file, bytes changed in the middle | "This file is damaged or incomplete" |
| 900 MB in one part of a small file, 30,000 parts, tables 100,000 deep | Refused in less than a second |
| Entities that grow (billion laughs) or read `/etc/passwd` | Refused |
| `\write18`, `\input{/etc/passwd}` and others as text | Printed as text, not run |
| 60,000 paragraphs | Imported in 5 seconds |
| More than the time limit (set to 1 second) | "took too long"; container and folder gone |
| Project created before the review, or a refused file | No project is made |
| Four clicks on Create at once | One project |
| Another person's import: create, discard | 404, and it stays with its owner |
| Cancel; an hour passes; restart | The converted file is deleted |
| 16 files at once with 2 at a time | All imported, 5 seconds together |
| No login; wrong CSRF token | 401; 403 |
| `ENABLE_WORD_IMPORT=false` | No menu entry, 404 |
| Compiles not sandboxed, or the image missing | Nothing is converted, general error |

A picture that is only linked is never fetched: the container has no network,
and a unit test checks that the converter opens no connection.

## Fixtures (#107)

`python3 services/clsi/word-import/test/samples.py FOLDER` writes them, the same
bytes each time. Everything in them is invented.

| File | SHA-256 begins | Holds | Must become |
| --- | --- | --- | --- |
| `thesis.docx` | `c4f732a0602ed903` | Title page, roman and arabic page numbers, contents list, 3 chapters, 4 equations (one numbered), 2 pictures, 2 tables with merged cells, footnote, 2 citations, 9 fields | `report` class, `\chapter`, `\ref`, `\cite`, `references.bib`, LuaLaTeX |
| `notice.docx` | `cb78935f8ac97309` | Letterhead with a picture, Hindi and English, ₹, nested list, signature | `article`, Shobhika for Hindi, one page |
| `question-paper.docx` | `1a2da5749858d493` | Marks at the right margin, matrix, limit, cases, integral, options in a table | 5 equations, one page |
| `report.docx` | `ff539284c399304b` | Tracked changes, a comment, landscape page | Changes as accepted, the comment after `%`, both reported |
| `article.docx` | `6bd4ca1035053d35` | Two columns, two different pictures that are both named `image.png`, typed "Figure 2" | Two files, `\ref` to the right one |
| `flowchart.docx` | `bf4ea034f266da13` | Shapes and connectors, grouped and loose | TikZ |

![Notice and question paper: as Word files, and as imported](evidence/word-import-92-notice-paper.png)

![Thesis: as a Word file above, as imported below](evidence/word-import-92-thesis.png)

In each picture the Word file was drawn by LibreOffice without its formula
part, so the equations are missing on that side only.

## Pictures with the same name (#198)

`article.docx` has `word/media/a/image.png` and `word/media/b/image.png`. The
project has both, and each figure shows its own:

| File | SHA-256 begins | Figure |
| --- | --- | --- |
| `figures/image.png` | `ac97af0f40ff5b0d` | 1, `\label{fig:the-first}` |
| `figures/image-2.png` | `60e806ae7fdcb2f3` | 2, `\label{fig:the-second}` |

Names that differ only in capital letters are kept apart too, and a picture that
is used twice is stored once.

## Not done

- Not tried on the Institute server, and not by a group of users.
- The dialog was tested with its component tests and through its addresses, not
  in a browser window: there are no screenshots of it.
- Pages do not break where Word breaks them. Page borders, 3-D charts, form
  fields and embedded files are left out or become text, and the report says so.
- Old Hindi fonts other than Kruti Dev and DevLys are reported, not converted.
- LaTeX or PDF to Word (#53, #93) is not part of this.
