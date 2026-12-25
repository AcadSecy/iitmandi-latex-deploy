# Files for judging PDF to Word

Four small PDFs for #93, #108, #136, #148, #200 and #201, with their sources. All names, numbers and addresses in them are made up. The results are in [pdf-to-word.md](../../pdf-to-word.md).

| File | Made from | What it tests |
| --- | --- | --- |
| `article.pdf` | `article.tex` | Two columns, headings, a numbered equation, two aligned equations, a list, a lined table with text around it |
| `letter.pdf` | `letter.tex` | Institute letter in English and Hindi, with a letterhead, a reference line, a subject and a numbered list |
| `scanned.pdf` | `letter.pdf` | The letter as a grey picture at 150 dpi. It has no text layer |
| `protected.pdf` | `article.pdf` | Needs a password to open. The password is `sample` |

Each PDF has one page.

`make.sh` also makes four files that are not kept here:

| File | What it tests |
| --- | --- |
| `figure.pdf` | A heading, one figure with its caption, and text |
| `long.pdf` | 51 pages, one more than the limit |
| `damaged.pdf` | The first 9000 bytes of `article.pdf` |
| `text.pdf` | A text file with the name of a PDF |

## Making them again

`./make.sh OUTPUT-FOLDER` makes all eight files. The four files here were made on 25 December 2026 with TeX Live 2026 in the portal's compile image. New files get other checksums, because a PDF holds the time it was made. Use the files here to compare results.

SHA-256:

```
2f3c8e012b4bac611abb1e0d718550a547f82692c08f3a1c31a7571a2a787302  article.tex
472a413644be4f0dcf2d47c17c96cd86ae417bb8ada1e96e8d1369c4b4abbee1  letter.tex
1d9a06286624e2c563d555b6812051ac5ce9ce9dc610c8c8a1bd0bcec02faeca  article.pdf
8c4836184453c99d56f6301f41bba7384c9ac7f77b7fd35b2248d9a13037d698  letter.pdf
eb4733753cfaf31308d092a75081538157b7c8163b0305ea6450378c1825ddf8  scanned.pdf
f66cb633a969cd4ef92fce88dd620b4c16c3dec45f02bb008d8d2a5741805362  protected.pdf
355e6b8611756b0d1763b37134d3f704dc739fa2afe642c5ebe39bacd41c1ed6  make.sh
```

## Expected reading order

**Article:** the whole left column, then the right column, which holds only the table.

1. Title, the two authors, the date
2. Abstract
3. 1 Introduction, one paragraph
4. 2 Method: "The factor of safety is", equation 1, "Two lines that are aligned:", equation 2, equation 3, "We did three things:", three list items
5. 3 Results: "Table 1 has the numbers."
6. 4 Conclusion, one paragraph
7. The caption "Table 1: Angle and rain", then the table

The table may also stand in section 3, where the source has it. It may not split a sentence, a list or a group of equations. The page number 1 at the foot may be left out.

**Letter and scan:**

1. Letterhead in Hindi, letterhead in English, address
2. Reference number, date
3. "To", "The Head, School of Examples"
4. Subject
5. "Sir or Madam,"
6. The English sentence, then the Hindi sentence
7. Two numbered items
8. "Yours faithfully,", "(Name of the officer)", "Registrar"

**Figure page:** the heading "1 A figure", one line with both sentences, the figure, the caption. The source has no blank line around the figure, so the two sentences stand in one line above it, without a space between them.

**Protected, long, damaged and text file:** no Word file. Each gets a message of its own, with the reason.

## What counts as an editable Word structure

Open the Word file and look at `word/document.xml` inside it.

| Part | Counts | Does not count |
| --- | --- | --- |
| Heading | A paragraph with a Word heading or title style | Large or bold text in an ordinary paragraph |
| Paragraph | One Word paragraph for one paragraph of the original, which flows again when a word is added | One paragraph or text box for each line; several paragraphs joined into one |
| List | Paragraphs with Word's own numbering or bullets | A number or a bullet typed as text |
| Table | A Word table with one cell for each value. One cell can be changed and the cells next to it stay the same | A picture; text lined up with tabs or in text boxes |
| Formula | A Word equation, with its fractions, roots and powers | A picture; loose letters |
| Hindi | Devanagari text with the same characters as the source | A picture; letters in another order |
| Reading order | The order above | A part that stands between two parts that belong together |

A part that comes out as a picture is acceptable only if the portal says so. A picture of a whole page is never acceptable as the result.

## Checklist

Fill in one for each file and each build:

- [ ] Build, date, program that opened the Word file
- [ ] Time, and the message shown
- [ ] Headings with Word styles: how many of how many
- [ ] Paragraphs: which were joined or split
- [ ] Lists: items with Word's own numbering, and the numbers shown
- [ ] Table: rows and columns, and one cell changed as a test
- [ ] Formulas: how many are Word equations, how many pictures
- [ ] Hindi: words that match the source
- [ ] Reading order: every place that differs from the list above
- [ ] Losses, and whether the portal named them

The article has 1 title, 4 numbered headings, 3 list items, a table of 3 rows and 3 columns, and 3 equations. The letter has 2 list items and 7 Hindi words, and no table or equation.

## What these files do not test

- **Text in the right column.** Only the table stands there.
- **A figure between two paragraphs.** In `figure.pdf` all the text stands above the figure.
- A footnote, references, a table without lines, merged cells.
- **A page with much Hindi.** 11% of the letters are Hindi. The converter reads a page from a picture when more than 12% are.
- **A poor scan.** The scan is straight, clean and evenly lit.
- **Long documents** and real ones.
