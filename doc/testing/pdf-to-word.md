# PDF to Word

**Status, 25 December 2026:** tried in the running portal, all checks below passed, and switched on at the Institute. The setting is off unless set, and `deploy/server/server.env` sets `PDF_TO_WORD_ENABLED=true`, which turns it on by itself or together with PDF to LaTeX.

**New project › PDF to Word** takes a PDF, a scan or a photo of a printed page and gives a Word file to download. The dialog then lists the places to compare with the original. No project is made.

## How it works

Nothing new is installed. Two parts that the portal already has do the work:

1. PDF to LaTeX ([conversion-pilot-143-144.md](conversion-pilot-143-144.md)) reads the file in a locked-down container of the app's own image, with the same limits: 20 MB, 50 pages, two files at once.
2. The compile service gets the draft and the original (`POST /convert/draft-to-word`, `DraftToWordController.js`). Pandoc makes the Word file in the sandbox of the compile image, as for the Word download of a project. Parts of a page that are shown as they are, such as figures, are typeset there as pictures.

The upload and the Word file are deleted when the dialog is closed, and after 30 minutes at the latest (`CONVERSION_PILOT_REVIEW_MINUTES`).

It needs `SANDBOXED_COMPILES=true`, `CONVERSION_PILOT_IMAGE` and `PANDOC_IMAGE`. `deploy/server` has all three.

## What comes out

| In the PDF | In Word |
| --- | --- |
| Headings, paragraphs, bold and italic, lists, footnotes | The same, with Word's own styles |
| Tables with lines on all sides | Tables that can be edited, with their joined cells, the widths of their columns and their lines. The lines come from `services/clsi/pandoc/export.lua`; without its change of the same day the table has a line only under the first row |
| Tables with lines between rows only, or without lines | Tables that can be edited, with joined headings, and a line only under the first row |
| Formulas that were read with certainty | Word equations. Aligned ones stay together, each with its number |
| Other formulas on a line of their own, figures, charts | Pictures |
| Two columns | One column |
| A page where more than 12% of the letters are Hindi | Text read from a picture of the page. Every word needs a check |
| A page with less Hindi | Text taken from the PDF itself. It was right in the letter of the run below |
| Scans and photos | Text read from a picture of the page. Every word needs a check. Words that were not read with certainty stay pictures |
| The same letterhead on every page | Once, on the first page. The dialog names what was left out |
| Fonts, colours, page breaks, borders of single cells | Not copied |

Weak points seen in the tests: a small formula inside a line can lose its fraction or root; a table without upright lines whose cells do not stand clearly under each other can come out as lines of text or as a picture; the last line of a Hindi paragraph can become a heading; in a scan, some paragraph breaks are lost, a heading is found only when it is bold or larger than the text, and the dialog asks to check both. For a document whose project is on the portal, the project's own Word download is better.

## The run of 25 December 2026

Where: a copy of the live build `da59481a0e` on the Institute server, with PDF to Word switched on for that copy only. The files were uploaded in a browser at about 02:44 IST, with made-up accounts. The time runs from the click on Convert to the answer in the dialog. The files are in [fixtures/pdf-to-word](fixtures/pdf-to-word/README.md), with their sources, checksums, expected reading order and the rules for this checklist.

| File | Time | What the dialog said | Result |
| --- | --- | --- | --- |
| `letter.pdf` | 5.3 s | "Nothing stood out as doubtful. Still compare the Word file with the original before you rely on it." | Word file |
| `article.pdf` | 5.2 s | "Left out as page number or running title: 1" | Word file, with the table and one sentence in the wrong place |
| `scanned.pdf` | 10.2 s | "The text of page 1 was read from a picture of the page. Check names, numbers and symbols letter by letter." and "4 parts of page 1 could not be read and are shown as in the original." | Word file, text without its structure |
| `protected.pdf` | 3.1 s | "This PDF is protected by a password or encryption, so it cannot be read. Save a copy without the protection and convert that. Nothing was kept." | Refused, no Word file |
| A second file of the same person while one is running | | "Another of your files is still being converted" | Refused |

A scan and a protected PDF get different messages, and neither gives an empty Word file.

### More checks on the same copy

At 02:54 IST, in a browser, with two made-up accounts. The files come from the same `make.sh`.

| Check | Result |
| --- | --- |
| A page with a figure and its caption | Word file with the picture and the caption |
| The same Word file downloaded twice from one dialog | The same file both times, 16,087 bytes |
| Another signed-in person asks for the job or for its Word file | "Not found" (404) |
| The owner asks for the Word file after Close | "Not found" (404) |
| Cancel while the file is being read | The job is gone (404). The same person could convert the next file at once |
| A damaged PDF | Refused: "This file is damaged or is not a valid PDF, PNG or JPEG file, so it cannot be read. Nothing was kept." |
| A text file with the name of a PDF | Refused: "Only PDF, PNG and JPEG files can be converted. Nothing was kept." |
| A PDF of 51 pages | Refused: "This PDF has more than 50 pages, the most that can be converted at once. Convert a shorter part of it. Nothing was kept." |
| Uploads, drafts and Word files left on the server afterwards | None in the app's data and temporary folders. Only the empty folder for conversions was there |

### What is in the Word files

The Word files were judged by reading their XML and by opening them in LibreOffice 26.2.

| | Article | Letter | Scan of the letter |
| --- | --- | --- | --- |
| Headings with Word styles | Yes: title, authors, abstract and 4 of 4 headings. Their numbers are typed text | Letterhead and subject became headings | None. Letterhead and subject are ordinary text |
| Paragraphs | Right, except one sentence that went into the caption of the table | Right, but short lines were joined: "To" with the next line, the officer's name with "Registrar" | Joined: everything from the reference line to the English sentence is one paragraph |
| List | 3 of 3 items with Word's bullets | 2 of 2 items with Word's numbers | 1 of 2. The first item has a typed "1.". The second is a list item and shows 1 instead of 2 |
| Table | 3 rows and 3 columns, all 9 values right, each in its own cell | None in the original | None in the original |
| Formulas | 3 of 3 are Word equations, with the fraction, the root and the powers. The equation numbers are inside them | None in the original | None in the original |
| Hindi | None in the original | 7 of 7 words, the same characters as in the source | 0 of 7 words as text. All are in 3 pictures |
| Reading order | Two mistakes, defects 1 and 2 below | Right | Right |
| Lost | Two columns, table lines except one under the first row, page number | Centred letterhead, date at the right | As in the letter, and the italics. The reference number is a picture |

All other English words and numbers of the scan were read correctly, compared with the source. All words of the letter match the source. No file has a picture of a whole page.

The page with the figure has a heading with Word's style, one paragraph, the figure as a picture (406 by 306 pixels, 199 dpi) at about its original size, and the caption "Figure 1: A made-up picture" with Word's caption style. The order is right. The two sentences are one paragraph without a space between them, "Some words before the figure.Some words after it.", because they stand like that in the PDF.

### Editing

One table cell was changed in LibreOffice: South, Angle, from 41 to 57. The file was saved as a Word file, opened again and written as a PDF. The new value was there, and the other eight cells were the same. Changing the cell in the XML gave the same result: that line was the only difference in the text of the whole document.

A heading, a paragraph and a list item of the article were changed in the same way. So were the subject, the Hindi sentence and a list item of the letter, and two lines of the scan. All the changes were in the saved file.

### Defects

1. **Article: the table stands in the wrong place.** In the PDF it is alone in the right column, beside the two aligned equations. In Word it stands between equation 2 and equation 3.
2. **Article: a sentence left its place.** "Two lines that are aligned:" belongs before equation 2. It became the end of the caption: "Table 1: Angle and rain Two lines that are aligned:".
3. **Article: the dialog names neither of these.** It speaks only of the page number.
4. **Article: the two aligned equations** became two separate equations and are no longer aligned.
5. **Letter: joined lines are not named.** The dialog says that nothing stood out. The Hindi and the English letterhead are one heading.
6. **Scan: the second list item shows the wrong number,** 1 instead of 2. The dialog does not name it.
7. **Scan: headings and most paragraph breaks are lost.** The dialog does not name it.

### Corrected after this run

The same three files were converted again on 25 December 2026 with the reader and the Word step alone, outside the portal. "Before" is the reader of that run.

| Defect | Now |
| --- | --- |
| 1 and 2 | The left column is read to its end, then the table with its own caption. The page counted as one column before, because its right column holds only a table |
| 3 | The dialog says that the page has two columns and in which order they come |
| 5 | "To", the next line, the officer's name and "Registrar" are paragraphs of their own, and the Hindi and the English letterhead are two headings |
| 6 | Both items are in the list, as 1 and 2 |
| 7 | Short lines, such as "To" and "Registrar", are paragraphs of their own. Bold and larger lines of a scan are now headings, see below. The dialog asks to check headings, lists and paragraphs |
| 4 | The two equations are one aligned equation, with (2) and (3) beside its lines, see below |

Two more mistakes of the reader are corrected: a footnote close under a short line was mixed into it letter by letter, and "(A. Student)" lost its first letter, which was taken for the number of a list item. A name under the title of a page in two columns stays a name.

### PDFs made by Microsoft Word

On the evening of 25 December 2026 the reader and the Word step ran, outside the portal, on PDFs that Microsoft Word had saved or printed, on PDFs that LibreOffice and Google Docs had made from Word files, and on scans of printed letters. These were real documents, so they are not in this repository. They showed mistakes that the made-up files had not shown:

| Before | Now |
| --- | --- |
| Ordinary text became headings when the tables of the document had smaller letters and filled most of it | The size of the text is counted without the tables, and a size that fills whole paragraphs is not a heading's |
| A ruled table with joined cells, or with more than one line of text in a cell, was mixed up or became a picture | `worker/grids.py` reads the lines of the table first and then what stands in each cell. Joined cells, column widths and line breaks are kept |
| A heading over two columns of a table without upright lines moved into the next cell | It goes over its two columns |
| The letterhead came again on every page | It is kept on the first page |
| In a scan, bold headings of the same size as the text were ordinary text | The thickness of the strokes tells them apart |
| Lists of names and lines set with a tab ran together | Each line stays a line |
| "A NATIONAL PLAN" was read as section A, and "3.Results" as text | As they are meant |
| Aligned equations came one by one | One aligned equation, with the numbers of its lines |
| Emoji and other rare characters became boxed codes | They are kept in the Word file. A character that the PDF does not explain is shown as [?] |

The tests for these are in `worker/test_convert.py` (`WordPages` and `Scans`) and `test/unit/src/ConversionDraft.test.mjs`, with pages made for the test.

77 PDFs on the test machine, the ones of this folder included, were read before and after. The result changed for 13, each time in one of the ways above.

## Compared with LibreOffice's own import

LibreOffice can open a PDF as a Writer document and save it as a Word file (`--infilter=writer_pdf_import --convert-to docx`). LibreOffice 26.2 was run with the same four files on a laptop that does not have the fonts of the PDFs, and the Word files of the article and the letter were opened in it again. No other way was run.

| | PDF to Word in the portal | LibreOffice's own import |
| --- | --- | --- |
| Editing the article | Headings, paragraphs, list, table and equations of Word | 65 loose text boxes, mostly one or less than one line each. No headings, list, table or equation. A paragraph does not flow again when a word is added |
| Editing the letter | Headings, paragraphs and list of Word | 27 loose text boxes, nothing else |
| Reading order | Article: the table and one sentence are in the wrong place. Letter: right | Article: the lines of the table are mixed with those of the equations. Letter: in the file, "13" comes before the Hindi word that it follows |
| Loss | Columns, table lines, alignment | Columns and table lines are kept. The last word of many lines cannot be seen, because the text is wider than its box: "Abstrac", "measured the". The equations are loose letters, words stay cut at the end of a line, and one of 7 Hindi words has its letters in a wrong order |
| Time | 3 to 10 s, as seen in the browser | Less than 1 s, for the program alone on another machine. The two times cannot be compared directly |
| Scan | Text, with 4 parts as pictures and a warning | One picture of the page, no text and no warning |
| Protected PDF | Refused, with what to do next | Refused with "source file could not be loaded" |

**Decision:** keep the portal's own way. Its text can be edited as a document. LibreOffice's import gives loose boxes with words cut off, and a scan stays a picture.

## Earlier tests

On 24 December 2026 the reader and the Word step were run one after the other, outside the portal, on a machine with Ubuntu's TeX Live 2026 and pandoc 3.9, the version of the compile image:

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

## Not tested

- The files opened in Microsoft Word itself.
- Real documents. All files so far were made for the tests.
- In the running portal: a page with much Hindi, a photo, text in both columns, a figure between two paragraphs, and a file over 20 MB. The earlier tests had Hindi and a two-column paper outside the portal.
- That a result which stays open is deleted after 30 minutes, and that a conversion is stopped when it takes too long. There are unit tests for both.
- PDF to Word on the live site. It has been on only in the copy.
