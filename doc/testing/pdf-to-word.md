# PDF to Word

**Status, 24 December 2026:** off. `PDF_TO_WORD_ENABLED=true` in `deploy/server/server.env` turns it on, by itself or together with PDF to LaTeX.

**New project › PDF to Word** takes a PDF, a scan or a photo of a printed page and gives a Word file to download. The dialog then lists the places to compare with the original. No project is made.

## How it works

Nothing new is installed. Two parts that the portal already has do the work:

1. PDF to LaTeX ([conversion-pilot-143-144.md](conversion-pilot-143-144.md)) reads the file in a locked-down container of the app's own image, with the same limits: 11 MB at the Institute, 50 pages, two files at once.
2. The compile service gets the draft and the original (`POST /convert/draft-to-word`, `DraftToWordController.js`). Pandoc makes the Word file in the sandbox of the compile image, as for the Word download of a project. Parts of a page that are shown as they are, such as figures, are typeset there as pictures.

The upload and the Word file are deleted when the dialog is closed, and after 30 minutes at the latest (`CONVERSION_PILOT_REVIEW_MINUTES`).

It needs `SANDBOXED_COMPILES=true`, `CONVERSION_PILOT_IMAGE` and `PANDOC_IMAGE`. `deploy/server` has all three.

## What comes out

| In the PDF | In Word |
| --- | --- |
| Headings, paragraphs, bold and italic, lists, footnotes | The same, with Word's own styles |
| Tables with lines | Tables that can be edited |
| Formulas that were read with certainty | Word equations |
| Other formulas on a line of their own, figures, charts | Pictures |
| Two columns | One column |
| Hindi, scans and photos | Text read from a picture of the page. Every word needs a check |
| Fonts, colours, page breaks, merged cells, borders | Not copied |

Weak points seen in the tests: short pages in two columns can come out in a wrong order; a small formula inside a line can lose its fraction or root; the last line of a Hindi paragraph can become a heading. For a document whose project is on the portal, the project's own Word download is better.

## Tests

The reader and the Word step were run one after the other on a machine with Ubuntu's TeX Live 2026 and pandoc 3.9, the version of the compile image:

| File | Result |
| --- | --- |
| Two-column paper: formulas, table, drawing, footnote, references | Word file. One of two displayed formulas as an equation, the other as a picture |
| Paper, question paper, report and notes from a word processor | Word files with tables, lists and equations |
| Six-page thesis | Word file |
| Hindi, from LaTeX and from a word processor | Word files with Devanagari text |
| Tilted grey scan | Word file with its two figures |
| 50 pages with tables and pictures | 12 s to read, 3 s to write |
| More than 50 pages, a password, a damaged file, not a PDF | Refused, each with its reason |

Unit tests: `modules/conversion-pilot` in `services/web`, `DraftToWordController.test.js` in `services/clsi`.

**Not tested:** the two steps together in the running portal with the published images, the Institute server, and the files opened in Microsoft Word itself.
