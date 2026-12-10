# Ground truth for photo and PDF page recognition

These fixtures give the conversion pilot fixed inputs with known answers: a phone photo of a handwriting-style notes page, a two-column typeset PDF and a PDF that mixes digital, scanned and pasted pages. For every region the manifest records where it is, what kind it is, the expected LaTeX and plain text, whether it belongs in the draft and the reading order. Everything was written for the fixtures. There is no coursework, no real handwriting and no personal data. No recognizer was run for this issue. The fixtures are the baseline for #132 (page routing), #143 (staging worker) and #144 (draft preview).

![Regions and reading order drawn over every fixture](evidence/recognition-105-regions.jpg)

Blue boxes are transcribed regions numbered in reading order. Orange boxes have no text layer. Red boxes marked x are left out of the draft. The green outline is the usable page area in the photo.

## Fixtures

All files are in [fixtures/recognition-105](fixtures/recognition-105). Together they take 0.97 MiB. The overlay above adds 0.29 MiB.

| File | What it simulates | Regions |
| --- | --- | --- |
| `phone-photo.jpg` | An A5 ruled notes page photographed from above at an angle: perspective with the top edge tilted by 2.7°, the page on a wooden desk with its own drop shadow, a soft cast shadow over the lower right, light falling off towards one corner, slight defocus, sensor noise and JPEG quality 85. 1200 × 1600 px. | 12 regions: a heading, five paragraphs, five display equations and one crossed-out line. The last paragraph is 41% under the cast shadow. |
| `notes-flat.png`, `notes-e1.png` to `notes-e5.png` | The same page rendered flat at 200 dpi before the photo simulation, and crops of its five equations with a 12 px margin. | Same 12 regions, in flat page pixels. |
| `two-column.pdf` | An A4 two-column article page with a text layer: full-width title, byline and abstract, three numbered display equations (one gathered, one aligned with cases), a booktabs table with its caption, a running header and a page number. | 25 regions: 19 transcribed, plus the two header halves, the page number and three equation numbers. |
| `mixed-scan.pdf` | A three-page worksheet. Page 1 is digital. Page 2 is only a 150 dpi greyscale scan, skewed 1.1°, with toned paper, a scanner-lid shadow on its left edge and JPEG quality 72. Page 3 is digital except for two regions pasted in as a 150 dpi raster with no text layer. | 26 regions: 9, 10 and 7 per page, including a table, a matrix and six display equations. |

The handwriting is simulated rather than written. Text uses TeX Live's Augie handwriting font with a random tilt and baseline shift for every word, and the maths uses Euler, which was designed to look like a mathematician's hand. Each equation is tilted slightly as a whole. This covers stroke style, uneven baselines and photo damage, but not the variation of real handwriting. In Augie the digit 1 looks like a capital I, as it does in many hands. The fifth paragraph contains one.

The `.tex` files beside the fixtures are the generated sources. They compile on their own with `pdflatex`.

## Manifest

[`manifest.json`](fixtures/recognition-105/manifest.json) lists each fixture, its pages and their regions. Its `coordinates` and `fields` entries explain every key. The main points are:

- **Coordinates.** Image regions are in pixels and PDF regions in points, measured from the top-left corner with y increasing downwards. `bbox` is left, top, right, bottom. Where a page is skewed or photographed, `quad` gives the four corners clockwise from the top left and `bbox` encloses them.
- **Usable area.** The photo's `pageQuad` is the page outline within the photo. Everything outside it is desk. `shadow` gives how much of each region the cast shadow covers, from 0 to 1.
- **Expected output.** `tex` is the expected LaTeX. It is the inline text of a heading, paragraph or caption, the body of a display equation without delimiters, or a complete tabular. `text` is the same content as plain Unicode for character error rates. Equations carry `display` and, in the article, their `number`.
- **What to leave out.** `transcribe` is false for the crossed-out line, running headers, page numbers and equation numbers. An equation number region names its equation in `of`.
- **Reading order.** `readingOrder` lists each page's transcribed regions in reading order. In the two-column page each region also has `column`, which is full, left or right.
- **Text layer.** Each PDF page has `textLayer`: full, none or partial. Each region has `layer`: text or raster.

The region boxes come from pdfTeX. Each region is typeset as one box, and `\pdfsavepos` records its position at shipout. Paragraph boxes span the full measure. Equation, table and caption boxes are tight to what was typeset. The photo quads are the flat page boxes mapped through the same perspective transform that made the photo. The scan quads are rotated with the page. For page 3 the worksheet is compiled a second time with the two pasted regions left as blank boxes of the same size. The generator stops if any other region moves, then places their raster exactly over the gap.

## Checks

The generator and checker are in [`fixtures/recognition-105.py`](fixtures/recognition-105.py). Both ran on the Institute host (x86-64, 48 CPUs) in Docker with no network, 6 CPUs and a 4 GiB memory limit. The image was the live compile image, `ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:187c816413c010ad332d7b6f9b193342a4c7fcc96baf6083c9410e81dd69dbd0`, with Ubuntu's `python3-pil` added. That is `iitmandi/texlive-pi:2026.1`, the compile image of the deployed app at `013c3b7d01`. It includes pdfTeX 1.40.29 from TeX Live 2026, Poppler 24.02.0 and Pillow 10.2.0. Generation took 9 to 15 s, or 39 s on the first run, and checking took 11 s. Two separate generation runs gave byte-identical files.

`check` passed all 43 checks with no failures:

| Check | Result |
| --- | --- |
| Files | 12 files match the SHA-256 and sizes in the manifest. |
| Region coverage | Every dark pixel lies inside a region box. That covers 58,448 ink pixels on the flat notes page at 200 dpi, 18,780 on the two-column page at 100 dpi and 4,732, 3,924 and 1,997 on the three mixed pages. None fell outside. The scanned page was allowed one stray pixel in 2,000 for noise and needed none. Boxes stay inside their page, and no two boxes on a flat page overlap. |
| Reading order | `readingOrder` equals the transcribed regions in order. It runs down the full-width block, then the left column, then the right. |
| Text layer | The text `pdftotext` cuts from each box has the same words of two or more letters, and the same numbers, as its `text`. That held for 19 of 19 regions on the two-column page, 7 of 7 on mixed page 1 and 4 of 4 on mixed page 3. Mixed page 2 extracts no words, and none of the 12 raster regions on pages 2 and 3 has a text layer. Pages 2 and 3 each embed one image. Page 1 and the two-column page embed none. |
| Photo geometry | Rectifying the photo from `pageQuad` matches the flat page with a stroke correlation of 0.978. Moving one corner by 12 px drops this to 0.555. Region quads recomputed from the flat boxes agree with the manifest within 0.06 px. |
| Crops | All 5 equation crops are pixel-identical to their boxes in the flat page. |
| Expected TeX | The expected LaTeX of every transcribed region compiles with pdflatex in reading order. That covers 11 regions with 5 equations for the photo, 19 with 3 for the article and 23 with 6 for the worksheet. |

The checker also catches broken ground truth, which was tested on altered copies of the manifest. Moving one paragraph box 20 pt down produced 3 failures: overlap, words and coverage. Swapping two regions in reading order produced 1 failure. Moving one photo corner by 12 px produced 2.

Poppler extracted the article's table column by column instead of row by row, so the table check compares cells without regard to order. This matters for #132: the table needs layout analysis, while plain text extraction suffices for the prose.

## Reproduce

Build the image once, then generate into a new directory and check it:

```bash
docker build -t recognition-fixtures - <<'EOF'
FROM ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:187c816413c010ad332d7b6f9b193342a4c7fcc96baf6083c9410e81dd69dbd0
RUN apt-get update && apt-get install -y --no-install-recommends python3-pil && rm -rf /var/lib/apt/lists/*
EOF
run="docker run --rm --network none --cpus 6 -u $(id -u):$(id -g) -e HOME=/tmp -v $PWD:/w -w /w recognition-fixtures"
$run python3 doc/testing/fixtures/recognition-105.py generate regenerated-105 --image \
  "ghcr.io/acadsecy/iitmandi-latex-server-base@sha256:187c816413c010ad332d7b6f9b193342a4c7fcc96baf6083c9410e81dd69dbd0 + Ubuntu python3-pil 10.2.0"
diff -r regenerated-105 doc/testing/fixtures/recognition-105
$run python3 doc/testing/fixtures/recognition-105.py check doc/testing/fixtures/recognition-105 --overlay regions.jpg
```

`--image` only names the image in the manifest. With the name above, a fresh run reproduced every checked-in file byte for byte. If Ubuntu's Pillow package changes, the PNG and JPEG bytes may change too. In that case regenerate the fixtures and keep the manifest and fixtures from the same run.

## Not covered

- Real handwriting. Before handwritten recognition is enabled, add contributor-written pages with consent and no coursework. Results on the typeset handwriting do not predict accuracy on real notes.
- Hindi or mixed scripts, colour scans, pages rotated by 90° or 180°, EXIF orientation, page curl and photos of more than one page.
- Paragraphs split across columns or pages, footnotes, figures and multi-page tables.
- Encrypted, malformed or oversized files. These belong to the bounds tests in #143.
- Accuracy, latency or memory use of any recognizer.
