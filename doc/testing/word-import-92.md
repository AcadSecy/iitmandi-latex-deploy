# Word files as LaTeX projects (#92, #46, #107, #135, #198)

24 and 25 December 2026. What was tried, with which files, and what came out. What the
import does and how it is isolated is in
[`services/clsi/word-import/README.md`](../../services/clsi/word-import/README.md).

Tested on staging `d26b789` with these changes, on one amd64 machine with four
cores: every service of the app, nginx with the repository's configuration,
sandboxed compiles in Docker with the image that `deploy/iitmandi/texlive`
builds (TeX Live 2026). Two things differ from the server: MongoDB is 4.4, which
does not take three index changes of the migrations, and sign-in was local. This
first test did not touch the Institute server. The test
[in a browser](#in-a-browser) did run there, on a copy of the live build.

## Decision (#46)

Go, with a converter of our own instead of Pandoc. Pandoc keeps the text, but
drops what an office or a thesis depends on: page size and margins, headers and
footers, the look of tables, cross-references that follow their numbers, old
equations, drawings and charts. At that time it also needed an image of its own
on the server. The converter here is Python's standard library and runs in the image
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

For this test `deploy/pi/smoke-test.py` also imported a Word file. On the copy of
the portal it passed completely (26 steps), the earlier ones included: log in,
project from the example, compile, sandbox. The Word part was lost when #378 was
merged and was put back on 25 December. Where Word import is off, it only checks
that the address answers 404.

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
| The compile image missing | Nothing is converted, general error |

A picture that is only linked is never fetched: the container has no network,
and a unit test checks that the converter opens no connection.

## Fixtures (#107)

`python3 services/clsi/word-import/test/samples.py FOLDER` writes them, the same
bytes each time. A test checks that. Everything in them is invented.

| File | Holds | Must become |
| --- | --- | --- |
| `thesis.docx` | Title page, abstract in English and Hindi, roman and arabic page numbers, header and footer, contents list, 3 chapters with 3 levels of headings, nested list, 4 equations (one numbered), 2 pictures, a table with merged cells, footnote, 2 citations, 9 fields in the text | `report` class, `\chapter`, `\tableofcontents`, `\footnote`, `\multirow`, `\ref`, `\eqref`, `\citep`, `references.bib`, LuaLaTeX |
| `notice.docx` | Letterhead with a picture, Hindi and English, ₹, link, nested list, signature | `article` class, `enumerate`, LuaLaTeX, Noto Sans Devanagari for Hindi or Shobhika where Noto is missing, one page |
| `question-paper.docx` | 5 equations (integral, matrix, root, limit, cases), marks at the right margin, 2 tables (one with the options), page number in the footer | 5 equations that can be edited, `bmatrix`, `cases`, one page |
| `report.docx` | 2 tracked changes (words added, words deleted), a comment, a table of 13 columns on a landscape page, program code, a typed list of references | Changes as accepted, the comment after `%`, both reported; `landscape`, `Verbatim`, `\cite` |
| `article.docx` | Two columns, headings, a numbered equation, two different pictures that are both named `image.png`, typed "Fig. 1" and "Fig. 2" | `multicols`, two files, each `\ref` to the right one |
| `flowchart.docx` | Shapes and connectors, loose and as a group in Word's old format, a text box | 2 TikZ drawings, the box as a frame in the text |

SHA-256 of each file, in the form that `sha256sum -c` reads:

```
93592e7785be857b44f3266630de0e094bb71fe5ce21e90d0747db76036da82c  thesis.docx
67dfa744762b8f99ea2e3166ef33750288001f84ebbc7623f47e23225ff3d5da  notice.docx
dd5394a9717d7dd5f1f085c0b72ed065faa1b8e8f408a2f3d13e875873981b27  question-paper.docx
d6da8ab7438ac639f1ea227b5dc79de64af107b5a7683afb8bd9556af82e9d43  report.docx
06840c892baacb3d3e28486e52daeed18a0485ffac08d01c15d5fddfd640e9d3  article.docx
cf1f12f46132642ae2f93c05479db374d2e9dbd24533d922b369cebdd955ab51  flowchart.docx
```

Python 3.11, 3.12 and 3.14 write the same bytes (zlib 1.3.1 and 1.3.2). A Python
with another compression library may pack the same content differently.

Where to find what #107 asks for:

| Asked for | In |
| --- | --- |
| Word's own equations | Thesis (4), question paper (5), article (1) |
| Embedded picture | Thesis (2), article (2), notice (1) |
| Headings | Thesis (6), article (4), report (4), flow chart (1) |
| Table | Thesis, notice, question paper, report |
| Footnote | Thesis (1) |
| Tracked change | Report (one insertion, one deletion) |
| Hindi text | Thesis (103 Devanagari letters and signs), notice (85) |

Losses in these files that are known and accepted:

- **Report:** the deleted words are gone, and so is who made each change.
- **Thesis:** LaTeX makes the contents list and the list of references anew, so
  they can look different.
- **Thesis, question paper:** "sin" and "tan" were typed as plain letters in the
  equation. They stay letters in italics and do not become `\sin` and `\tan`.
- **Article:** the typed "(1)" in the text stays text. It does not point to the
  equation.
- **Flow chart:** the drawings are drawn again and have to be compared with the
  original. The text box stands where it is anchored.
- **All:** Times New Roman, Arial and Calibri become free fonts like them, and
  pages break where LaTeX breaks them.

The review names the changes of the report, the new lists of the thesis and the
drawings. It does not name the function names, the typed "(1)" or the fonts.

![Notice and question paper: as Word files, and as imported](evidence/word-import-92-notice-paper.png)

![Thesis: as a Word file above, as imported below](evidence/word-import-92-thesis.png)

In each picture the Word file was drawn by LibreOffice without its formula
part, so the equations are missing on that side only.

## Pictures with the same name (#198)

`article.docx` has `word/media/a/image.png` and `word/media/b/image.png`. The
project has both, and each figure shows its own:

| File | SHA-256 | Figure |
| --- | --- | --- |
| `figures/image.png` | `ac97af0f40ff5b0d350094357e8c6dece7290930a1a08f032169f179ec91f749` | 1, `\label{fig:the-first}` |
| `figures/image-2.png` | `60e806ae7fdcb2f3ad1fa84079958d39082aebd9b4a06c0c91b36e9d1a59a522` | 2, `\label{fig:the-second}` |

Names that differ only in capital letters are kept apart too, and a picture that
is used twice is stored once.

## What runs the conversion (#135)

#135 asks for the Pandoc runner of the Word import. There is none: Word import
does not use Pandoc. It runs `services/clsi/word-import/convert.py` with the
`python3` of the image that compiles documents.

Measured on the Institute server on 25 December 2026, build `da59481a0e`:

| | |
| --- | --- |
| Compile image | `iitmandi/texlive-pi:2026.1` |
| Image id | `sha256:31dd09c65328370b9678f5969d2f0bcdde5b37e4aaa0a4141e6af85ab0661513` |
| Image created | 2026-12-24T12:40:43Z |
| Python, runs the converter | 3.12.3 |
| TeX Live, compiles the project | 2026, LuaHBTeX 1.24.0 |
| Pandoc, not used by Word import | 3.9.0.2 |

Pandoc is in this image for the exports ([`word-export-53.md`](word-export-53.md))
and for PDF to Word ([`pdf-to-word.md`](pdf-to-word.md)). The platform's own import
of Word files does use Pandoc. It is still in the code, but it needs
`ENABLE_PANDOC_CONVERSIONS=true`, and `deploy/server` sets `export`. The
comparison under [Decision](#decision-46) was made with Pandoc 3.1.3 and was not
repeated with 3.9.0.2.

**What the converter returns.** A ZIP with the project, and a report. For
`thesis.docx` the ZIP holds:

| File | Bytes |
| --- | --- |
| `figures/image1.png` | 165 |
| `figures/image2.png` | 360 |
| `import-notes.txt` | 309 |
| `main.tex` | 6,334 |
| `references.bib` | 422 |

Its SHA-256 is `6550c123f8b87db8ef3afdf58b9399fd9396cc98b6336736c2a3b733f5de8c7f`.
This list was made outside the server, with the converter of the same build and
Python 3.11, 3.12 and 3.14; all three gave the same ZIP. Every project has
`main.tex` and `import-notes.txt`. The notice adds one picture and the article two;
the question paper, the report and the flow chart add nothing.

**Switched off.** With `ENABLE_WORD_IMPORT=false`, with no value, or without
sandboxed compiles, Word import is off: no menu entry, and its address answers
404. It does not fall back to Pandoc. These tests show it:

- `services/web/modules/word-import/test/unit/src/WordImportSettings.test.mjs`:
  the setting is on only when both `ENABLE_WORD_IMPORT` and `SANDBOXED_COMPILES`
  are `true`.
- `services/clsi/test/unit/js/WordImportManager.test.js` and
  `WordImportController.test.js`: CLSI checks the same for itself, answers 404 and
  opens no file.

## In a browser

25 December 2026, on a copy of the live build `b2381c429f` on the Institute
server, with made-up accounts and the six files above. The code of the Word
import is the same as in `da59481a0e`.

| Tried | Result |
| --- | --- |
| New project > Word document, choose a file | The review shows what was kept, changed and left out |
| Cancel | No project is made |
| Create project | The project opens and its PDF appears, for all six files |
| Export the notice and the thesis as Word files again | All Devanagari letters are there: 85 of 85, and 103 of 103 |

## Changes and comments (#197)

Checked on 25 December 2026 in the review window of a throwaway copy, build `da59481a0e`, with `report.docx` and a second made-up file that has one of each kind.

| In the Word file | In the project | In the review and in `import-notes.txt` |
| --- | --- | --- |
| Inserted text, also Hindi | there | counted, 1 each |
| Deleted text, also Hindi | gone | counted, 1 each |
| Inserted and deleted table row | there, gone | counted, 1 each |
| Moved text | only at the new place | counted, 2 for a move, as Word has two marks for it |
| Only the formatting changed | the new formatting | not counted |
| Comment in the text, in the title, in Hindi, over two paragraphs | once each, after a `%` sign before the paragraph | counted, 1 each |

`report.docx`: "The document has 2 tracked changes. The text is as if every change were accepted." and "1 comment from Word is in the source after a % sign. It isn’t printed." The file has one insertion, one deletion and one comment. The second file: 8 changes and 3 comments, as in the file.

## Not done

- Not tried with real documents in the browser, and not by a group of users.
- Microsoft Word itself was not used: the six files come from a script, and no
  exported file was opened in Word.
- There are no screenshots of the dialog.
- Pages do not break where Word breaks them. Page borders, 3-D charts, form
  fields and embedded files are left out or become text, and the report says so.
- Old Hindi fonts other than Kruti Dev and DevLys are reported, not converted.
- LaTeX or PDF to Word (#53, #93) is not part of this.
