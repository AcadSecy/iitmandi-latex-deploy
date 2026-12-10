# Routing PDF pages by text layer

The conversion pilot needs to know, page by page, whether a PDF's text can be read from its text layer or has to be recognised from the image. [`fixtures/page-routing-132.py`](fixtures/page-routing-132.py) decides this for every page. It finds image areas without text on otherwise digital pages and places them in reading order between the text. It also passes along the source page number, quality measures and review warnings. It builds on #71, which read text layers with Poppler and scans with Tesseract, and it is checked against the #105 fixtures.

No recognizer runs here. Areas that need recognition come out as page areas, and as greyscale PNGs on request, for the worker in #143. The script now lives in the conversion pilot's worker, as [`services/web/modules/conversion-pilot/worker/page_routing.py`](../../services/web/modules/conversion-pilot/worker/page_routing.py), and `fixtures/page-routing-132.py` is a link to it, so the commands below still work. The worker of #143 runs it only when `CONVERSION_PILOT_ENABLED=true`; see [conversion-pilot-143-144.md](conversion-pilot-143-144.md).

![Routing drawn over the #105 fixtures](evidence/page-routing-132.jpg)

Blue boxes are text-layer blocks. Orange areas go to recognition and grey blocks are left out. The red line joins blocks and areas in reading order. Numbers count the parts of each page.

## How a page is routed

| Route | When | What the draft gets |
| --- | --- | --- |
| `text` | The page has three or more text-layer words and no image area without text over it. | The text layer in reading order. |
| `mixed` | The page has a text layer, and an image on it has ink that no word covers. | Text parts with the areas for recognition between them, in reading order. |
| `ocr` | Fewer than three text-layer words and something visible on the page. | The whole page for recognition. |
| `blank` | No words and no ink. | Nothing, with a notice. |

The script uses Poppler's command-line tools only, which the platform's image already has:

1. **Refusals.** Some files are refused before any page is routed: files without a `%PDF-` header, over 10 MiB, encrypted, without pages or over 10 pages. So are files with a page side over 24 inches, files whose images hold over 100 million pixels in all, and files Poppler cannot read. The file and page limits are #71's proposed pilot limits. Image sizes come from the `pdfimages` listing, before any image is decoded. Every Poppler call has a 30-second timeout that kills its process group. #143 tests the full bounds in the worker.
2. **Text layer.** `pdftotext -bbox-layout` gives every word, line and block with its box.
3. **Images.** `pdftohtml -xml` gives where each image sits on the page, and `pdfimages -list` its resolution.
4. **Ink without text.** The page is rendered in grey at 100 dpi. Word boxes, widened by 2 pixels, are blanked, and the remaining dark pixels are grouped. A group joins ink up to 12 pt across and 6 pt down. Groups no thicker than 2 pixels are rules, such as fraction bars and table lines. Groups under 40 pixels are specks. Both are dropped. A group that lies mostly inside an image goes to recognition. Any other group is drawn content, such as a figure or a piece of a large brace. It is not sent to recognition, and it is reported once it covers 0.5% of the page.
5. **Reading order.** Blocks of up to ten words in the top and bottom 7.5% of the page are left out as running headers and page numbers, and listed. A column gutter is a vertical line in the middle 40% of the page with at least a fifth of the words on each side and at most 35% crossing it. On a two-column page, full-width blocks are read in turn. Between two of them the left column is read before the right. Lines that share a band, such as table cells and the parts of an equation, are joined left to right on one line.
6. **Rotation.** Poppler gives a page with `/Rotate` 90 or 270 its unrotated size but places words as the page is shown, so the router swaps the size. A test page drawn upright at 0, 90, 180 and 270 degrees routes the same at each.

These settings were tuned on the #105 fixtures and the synthetic test pages only.

## Output

`route` prints one JSON object per PDF: the file name and SHA-256, the Poppler version and the pages in each route. `needsReview` lists the pages with any warning except `left-out`. Then comes one entry per page, here page 3 of the mixed worksheet, shortened:

```json
{
  "page": 3, "size": [595.28, 841.89], "rotation": 0, "route": "mixed", "textLayer": "partial",
  "parts": [
    {"text": "Question 5\n\nUse the identity proved in the handout extract below.", "box": [70.87, 68.23, 328.57, 104.52], "blocks": ["..."]},
    {"ocr": 1, "box": [72.0, 113.0, 208.0, 122.4]},
    {"ocr": 2, "box": [245.5, 132.4, 349.1, 162.0]},
    {"text": "Then evaluate the sum of the first ten cubes:\n\n∑︂ 10\n\nk 3 = 3025\n\nk=1", "box": [70.87, 167.13, 329.83, 227.0], "blocks": ["..."]}
  ],
  "ocrRegions": [
    {"id": 1, "box": [72.0, 113.0, 208.0, 122.4], "whole": false, "file": "page-3-area-1.png", "dpi": 300, "pixels": [567, 41]},
    {"id": 2, "box": [245.5, 132.4, 349.1, 162.0], "whole": false, "file": "page-3-area-2.png", "dpi": 300, "pixels": [433, 124]}
  ],
  "leftOut": [{"box": [294.91, 788.62, 300.36, 804.08], "text": "3"}],
  "quality": {"words": 28, "characters": 106, "unmappedCharacters": 0, "images": 1, "imageShare": 0.058,
              "scanPpi": 150, "inkOutsideText": 0.242, "columns": 1, "mathFonts": ["LMMathExtension10-Regular", "..."]},
  "warnings": [{"code": "partial-text-layer", "message": "Page 3 has 2 area(s) of an image with no text layer over them (72,113 to 208,122 pt; 246,132 to 349,162 pt). ..."}, "..."]
}
```

Boxes are in points from the top-left corner of the page as shown, left, top, right and bottom, like the #105 manifest. `page` is the page number in the uploaded PDF, so a draft can cite it.

- `parts` is the page in reading order. A text part has one line per row of the page, with a blank line between blocks, and lists its blocks in order so a preview can highlight them. An `ocr` part refers to an entry in `ocrRegions`.
- `ocrRegions` gets `file`, `dpi` and `pixels` when `--rasters DIR` is given. Each area is then rendered as a greyscale PNG at 300 dpi, lower if it would exceed 10 megapixels. A whole A4 page is 2481 × 3508 pixels.
- `quality` has the word and character counts, characters without a Unicode mapping, the number of images and the share of the page they cover, the lowest image resolution and the share of ink outside every word box. Text pages add the column count and the maths fonts. Scanned pages add the measured skew.
- `--words` adds every word with its box and part.

| Warning | Given when |
| --- | --- |
| `no-text-layer` | The page goes to recognition as a whole. |
| `partial-text-layer` | Image areas on a text page have no text over them. The message lists their boxes. |
| `low-resolution` | An image on a page that needs recognition is under 200 ppi. |
| `skewed` | A scanned page tilts by 0.5° or more. |
| `stray-text` | A page with fewer than three words had some; they were ignored. |
| `drawn-page` | A page with no text layer has no image either, so its content is shapes. |
| `drawing` | Drawn content without text covers 0.5% of a text page or more. |
| `text-over-image` | Images cover 80% of a page that has a text layer, which usually means an earlier OCR layer over a scan. |
| `columns` | Two columns were found. |
| `math-as-text` | The page uses maths fonts, so equations come out as loose symbols rather than LaTeX. |
| `side-by-side` | Two or more consecutive rows hold separate pieces, as in a table or a built-up equation. The message lists the areas. |
| `unmapped-characters` | Some characters have no Unicode mapping. |
| `blank-page` | The page is empty and left out. |
| `left-out` | Running headers and page numbers were left out. The message quotes them. |

## Results on the #105 fixtures

`check` routes the two fixture PDFs, compares every page and region with the manifest and prints one line per check. All 20 checks passed on the Institute host and on a laptop, and the two per-region reports were identical apart from the Poppler version. [The full per-page and per-region results](evidence/page-routing-132-results.json) are from the host.

| Page | Text layer in the manifest | Route | Regions routed as their layer says | Transcribed regions in reading order | Prose regions | Warnings |
| --- | --- | --- | --- | --- | --- | --- |
| two-column page 1 | full | text | 25/25 | 19/19 | 15/15 have every character. 13 are exact; p2 and p6 differ only by spaces inside inline maths (CER 0.03 and 0.015). | columns, math-as-text, side-by-side, unmapped-characters, left-out |
| mixed-scan page 1 | full | text | 9/9 | 8/8 | 6/6 exact | math-as-text, side-by-side, left-out |
| mixed-scan page 2 | none | ocr | 10/10 | Whole page to recognition | Not applicable | no-text-layer, low-resolution (150 ppi), skewed (1.05° measured, 1.1° in the manifest) |
| mixed-scan page 3 | partial | mixed | 7/7 | 6/6, with both pasted regions as areas for recognition in their place | 3/3 exact | partial-text-layer, low-resolution, math-as-text, left-out |

A region counts as routed to text when its words come from the text layer, and as routed to recognition when it and an area for recognition lie at least 90% inside one another. The running headers and page numbers were left out on every page, as the manifest expects. On the two-column page, Poppler's own reading order puts the right column's first paragraph after the section number "1" and before "Introduction". The router reads the whole left column first. The table comes out one row per line, `1 0.25372 3.7 × 10 −3`, without its structure. The three characters without a Unicode mapping are the pieces of the large brace in equation 3. Equations come out as loose symbols, for example `∑︂ 10`, `k 3 = 3025`, `k=1` on page 3. That is why `math-as-text` and `side-by-side` mark them for retyping.

## Tests

[`fixtures/page-routing-132-test.py`](fixtures/page-routing-132-test.py) has 26 tests and needs nothing beyond Python and Poppler. The Poppler tests are skipped where Poppler is missing. The tests cover:

- Layout without Poppler: rows for table cells and equations, the gutter on two-column pages only, full-width blocks between columns, parts with areas for recognition in place, side-by-side areas ending at a gap, margins, unmapped characters.
- Ink without Poppler: covered ink, rules, specks and light grey are not areas, and skew measured on lines tilted by −2°, 0° and 1.5°.
- Refusals: not a PDF, over the size limit, encrypted, too many pages, no pages, an oversized page, and images over the pixel limit, refused before `pdftohtml` runs.
- The #105 fixtures: the routes of every page, and `check` with no failures.
- Synthetic PDFs that the test writes itself: a blank page, a page that is only an image, an image pasted between two lines of text, the same at 90, 180 and 270 degrees, invisible text over a scan, drawn shapes beside text and on their own, a four-page PDF with one page of each route, PNGs for recognition, a malformed file and the command line's refusal output.

## Tested build and environment

On the Institute host (Intel Xeon Gold 5118 at 2.30 GHz), in Docker with no network, 6 CPUs, 4 GiB and an unprivileged user. The image was the deployed app image `ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003` (`sha256:c1085c823661f874f1f69b18413d7ef6d40e794edfc64f9f4fac9e66de403ebf`), with Python 3.12.3 and Poppler 24.02.0.

- The 26 tests passed in 9.7 s.
- `check` passed all 20 checks.
- Routing the two-column page took 0.50 s with a peak of 24 MiB. Routing the three-page worksheet took 0.96 to 1.08 s over three runs, peaking at 24 MiB. With `--rasters` it took 5.04 s and peaked at 36 MiB. Most of that time went into rendering page 2 at 300 dpi as a 915 KiB PNG.
- The overlay above came from the same image with Ubuntu's `python3-pil` 10.2.0 added. Only `--overlay` needs Pillow.

On a laptop with Python 3.14.4 and Poppler 26.01.0, the 26 tests and the 20 checks also passed.

## Reproduce

```bash
image=ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003
run="docker run --rm --network none --cpus 6 -u $(id -u):$(id -g) -e HOME=/tmp -v $PWD:/w -w /w --entrypoint python3 $image"
$run doc/testing/fixtures/page-routing-132-test.py
$run doc/testing/fixtures/page-routing-132.py check doc/testing/fixtures/recognition-105 --report results.json
$run doc/testing/fixtures/page-routing-132.py route doc/testing/fixtures/recognition-105/mixed-scan.pdf --rasters rasters
```

For the overlay, add Pillow to the image (`apt-get install python3-pil`) and pass `--overlay routing.jpg` to `check`.

## For #143 and #144

- **#143** runs `route` inside the bounded worker. It sends each `ocrRegions` PNG to the selected recognizer and keeps the page numbers. The refusals here are a first guard. The worker still has to enforce the file, page and pixel limits, the timeout, cancellation and scratch cleanup.
- **#144** shows the `parts` of each page in order beside the original, with recognised text in place of each `ocr` part. It puts each page's warnings next to that page. It offers to restore anything in `leftOut`, and it can highlight `blocks` or word boxes on the original.

## Not covered

- Recognition itself. Nothing measures OCR accuracy on the areas sent to recognition.
- Content turned sideways without `/Rotate`, such as a scan placed on its side. The page still goes to recognition when it has no text layer, but the skew measure and the grouping of ink assume upright lines.
- More than two columns, footnotes, and paragraphs that continue across columns or pages.
- Tables and equations are located but not rebuilt.
- Text turned into outlines beside a real text layer is reported as a drawing, not sent to recognition. Pictures on a text page are sent to recognition as possible pasted text, and the reviewer decides.
- Hindi, mixed scripts, and text layers in other scripts.
- Real student PDFs. Only the synthetic #105 fixtures and the test pages were used.
