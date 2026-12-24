# Cropped math recognition benchmark

**Decision:** No crop type is supported yet. The harness is ready and measured with a stub and with the plain Tesseract path from #71, which matched none of the 60 crops by any of the three scores. No math-aware model has run on the Institute host yet; first laptop runs of Pix2Text MFR 1.5 and PP-FormulaNet plus S are in [Adapters for Pix2Text and PP-FormulaNet](#adapters-for-pix2text-and-pp-formulanet-90). Keep formula recognition unavailable until an approved candidate passes the thresholds below on the Institute host.

## What the harness measures

[`fixtures/math-benchmark-131.py`](fixtures/math-benchmark-131.py) uses the Python standard library only. Its three subcommands are:

- `crops` typesets 15 synthetic formulas with the platform's TeX Live and writes grey PNG crops and `manifest.json`. Each formula is rendered at 300, 150 and 100 DPI, plus a 3-degree rotation at 150 DPI to imitate a slightly skewed photo. The formulas cover inline expressions, scripts, fractions, large operators, Greek letters and accents, sized delimiters, matrices, cases, aligned rows and `\text`. Use `--dpi`, `--rotate` and `--formula` to change the set.
- `run` passes every crop to one recogniser and writes a JSON report and a Markdown summary.
- `serve-stub` is a stub model process for testing the worker protocol.

The manifest format is a list of items with `id`, `image` (relative to the manifest), `tex` and optional `category`, `dpi` and `variant`. The #105 ground truth can be scored once its regions are exported as image files with this manifest.

### Scores

- **Exact** means the output string equals the expected TeX after trimming outer whitespace.
- **Normalised** compares token lists after removing `$`, `\[...\]` and `equation` wrappers, spacing and delimiter-sizing commands. It also maps synonyms such as `\le` and `\leq`, folds `\operatorname{sin}` into `\sin` and drops braces around a single token. The token edit distance gives a token error rate for near misses.
- **Rendered match** (`--render`) typesets the expected and predicted TeX in the same template, rasterises both and compares the ink bitmaps pixel by pixel. With the default zero tolerance this is the authoritative check that two spellings produce the same formula. Predictions are untrusted. The harness rejects file, shell, definition and `^^` escape commands before typesetting. It runs `pdflatex` with shell escape off, the paranoid file access setting for reading and writing and a 30-second timeout.

A category is **supported** only when its match rate reaches `--min-match-rate` (default 0.95) and warm p90 latency stays within `--max-warm-p90` (default 3 s). The rendered match drives that decision when `--render` is on. Otherwise the normalised match does. The report repeats this split by DPI and by variant.

### Latency and resources

- **Load** times `load()`, where a recogniser loads its weights. **First crop** is the first `recognise()` call afterwards. **Cold start** is their sum. **Warm** covers every later call over `--passes` passes (default 3), reported as median, p90 and maximum. Outputs that differ between passes are counted as unstable.
- A background thread sums the resident memory of the harness and every descendant process from `/proc` every 50 ms. Each phase reports its peak, wall time, CPU seconds and average cores used. CPU time includes the harness, finished child processes and the CPU a still-running worker used during the phase. The report also records the harness baseline and the kernel's maximum resident size for the harness and its largest child. The CPU model, usable CPUs, cgroup CPU and memory limits and thread environment variables are recorded with every run.

### Plugging in a model

A recogniser has `load()`, `recognise(image) -> str`, `describe() -> dict` and `close()`. It never sees the expected answer. There are four ways to run one:

| `--recogniser` | Use |
| --- | --- |
| `path/to/plugin.py:Class` or `module:Class` | An in-process Python adapter. Constructor options come from `--option key=value`. |
| `worker` with `--option argv='...'` | A persistent model process. It prints `{"ready": true, ...}` after loading, then answers each `{"image": path}` line with `{"tex": ...}` or `{"error": ...}`. Loading is timed until the ready line. Use this to keep a model's dependencies in their own environment or container. |
| `command` with `--option argv='... {image}'` | One process per crop with TeX on standard output. Every call includes model loading, so it measures cold cost only. |
| `tesseract` | The #71 plain OCR baseline. It is not math-aware and returns Unicode text. |

## Results on the Institute host

Ran on 7 December 2026 in a disposable container on the Institute host, an Intel Xeon Gold 5118 at 2.30 GHz with 48 logical CPUs and 61 GiB RAM. The container used the live image `ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003` with TeX Live 2026 (pdfTeX 1.40.29), Poppler `pdftoppm` 24.02.0 and Python 3.12.3. It had no network, a 6-CPU quota and an 8 GiB memory limit, and the harness ran as an unprivileged user. Tesseract 5.3.4 came from the Ubuntu 24.04 packages `tesseract-ocr` 5.3.4-1build5 and `tesseract-ocr-eng` 4.1.0-2, downloaded beforehand and installed offline. The crop set had 60 PNG files, 351 KiB in total and 54 to 773 pixels wide. Harness SHA-256 `5dbc225abf21`, manifest SHA-256 `5c1fa955591c`. All 19 unit tests passed in the container, including the three that need TeX Live.

Peak memory is the sampled total of the harness, about 19 MiB on its own, and its children. Tesseract ran with one OpenMP thread.

| Recogniser | Exact / normalised / rendered (of 60) | Typeset | Mean token error | Cold start | Warm median / p90 | Peak RSS | CPU while warm |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Stub returning the expected TeX | 60 / 60 / 60 | 60 | 0 | under 1 ms | under 1 ms | 19.1 MiB | negligible |
| Stub cycling correct, respelled, wrong, empty and unbalanced answers | 12 / 24 / 24 | 36 | 0.235 | under 1 ms | under 1 ms | 19.0 MiB | negligible |
| Worker stub with respelled answers, 1 s load, 0.05 s per crop and 256 MiB allocated | 0 / 60 / 60 | 60 | 0 | 1.43 s (load 1.38 s) | 0.051 / 0.051 s | 293.9 MiB, worker 273.1 MiB | 0.03 cores |
| Tesseract, single line (`--psm 7`) | 0 / 0 / 0 | 52 | 0.868 | 0.16 s | 0.145 / 0.167 s | 47.5 MiB, Tesseract 28.4 MiB | 1.02 cores |
| Tesseract, block (`--psm 6`) | 0 / 0 / 0 | 56 | 0.791 | 0.15 s | 0.151 / 0.178 s | 47.7 MiB, Tesseract 28.4 MiB | 1.02 cores |

The stub runs check the harness itself. Respelled answers were never exact but always matched after normalisation and rendering. Wrong answers typeset but never matched. Empty and unbalanced answers were reported as not typeset. The worker run put the 1-second load delay in load time, the 0.05-second delay in warm latency and the 256 MiB allocation in peak memory. Every crop gave the same output in each of the three passes.

Tesseract failed every category, DPI and variant, so the decision is unchanged from #71. It returns Unicode text and drops scripts, fraction bars and roots. Its closest result was `E=mc` for `E = mc^2` at 300 DPI. It read the 300 DPI Pythagoras crop as `rt+y=2` and the quadratic formula as `re PEN — 4dac` in single-line mode. The rendered comparison also exposed a gap in normalisation. Inside a fraction, `\dfrac` is set larger than `\frac`, but normalisation treats them as the same. An early stub run counted 4 such crops as normalised matches that did not render identically. The stub now avoids that respelling and a test keeps the case covered. Treat the rendered match as the deciding score.

## Candidates waiting for a weight download

Sizes are the exact files listed by each source on 7 December 2026. Memory and latency figures are vendor statements or estimates from the weight size, not measurements here, except the laptop runs in the #90 section below. The harness records host numbers once a download is approved.

| Candidate | Files to fetch and source | Size | Weight licence | Runtime and realistic CPU/RAM |
| --- | --- | --- | --- | --- |
| Pix2Text MFR 1.5 | The ONNX encoder and decoder and six JSON tokenizer and config files from [breezedeus/pix2text-mfr-1.5](https://huggingface.co/breezedeus/pix2text-mfr-1.5) at revision `1cef9f0bdcd6` | 119,654,633 bytes (114.1 MiB) | MIT on the model card. Code [Pix2Text](https://github.com/breezedeus/Pix2Text) is MIT. | TrOCR-style encoder and decoder in ONNX Runtime with `transformers` and `optimum` for preprocessing. Measured on a laptop with `pix2text-90.py`, which needs only `onnxruntime` and `tokenizers`: 274 MiB resident, 0.43 s p90 per crop on 6 threads. Its card reports character error rates on 485 real user crops. |
| PP-FormulaNet plus S | `inference.pdiparams`, `inference.json`, `inference.yml` and `config.json` from [PaddlePaddle PP-FormulaNet plus S](https://huggingface.co/PaddlePaddle/PP-FormulaNet_plus-S) at revision `3d46f557e3a1` | 263,548,202 bytes (251.3 MiB) | Apache-2.0. [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR) is Apache-2.0. | PaddlePaddle CPU 3.x with PaddleOCR 3.x. PaddleOCR reports 261 ms per formula on an 8-thread Xeon Gold 6271C in its high-performance mode and English BLEU 88.71. Measured on a laptop: 895 MiB resident, 0.70 s p90 per crop on 6 threads. [Module table](https://www.paddleocr.ai/latest/en/version3.x/module_usage/formula_recognition.html) |
| pix2tex (LaTeX-OCR) | `weights.pth` and the image resizer checkpoint from the [v0.0.1 release](https://github.com/lukas-blecher/LaTeX-OCR/releases/tag/v0.0.1) | 121,555,848 bytes (115.9 MiB) | The repository is MIT. The release states no separate weight licence, so confirm before redistributing. | PyTorch CPU with the `pix2tex` package, about 25 million parameters. Estimate 0.6 to 1 GiB resident and one to a few seconds per crop. PaddleOCR lists the same architecture at English BLEU 74.55, the lowest in its table. |
| Texo | The ONNX encoder, merged decoder and five JSON files under `onnx/` in [alephpi/FormulaNet](https://huggingface.co/alephpi/FormulaNet) at revision `b2668efe5112` | 80,138,944 bytes (76.4 MiB) | AGPL-3.0 for weights and [code](https://github.com/alephpi/Texo). Serving it to users over the network obliges offering the source, so it needs a licence decision first. | About 20 million parameters distilled from PP-FormulaNet-S, built for in-browser ONNX inference. Estimate under 0.5 GiB resident. Its [paper](https://arxiv.org/abs/2602.17189) gives GPU timings only. |
| UniMERNet small | The small `.pth` checkpoint with its config, preprocessor and tokenizer files from [wanderkid UniMERNet small](https://huggingface.co/wanderkid/unimernet_small) at revision `82cb85440138` | 812,434,441 bytes (774.8 MiB). The tiny model is 432,225,737 bytes. | Apache-2.0 for weights and [code](https://github.com/opendatalab/UniMERNet) | PyTorch CPU. An accuracy reference rather than an interactive choice: PaddleOCR measured its UniMERNet port at 8.3 s per formula on 8 CPU threads. Estimate 2 to 3 GiB resident. |
| TexTeller | `model.safetensors` with its tokenizer and config files from [OleehyO/TexTeller](https://huggingface.co/OleehyO/TexTeller) at revision `7b96df06b9d8` | 1,194,380,980 bytes (1,139.1 MiB) | Apache-2.0 | PyTorch CPU, about 300 million parameters. Expect several seconds per crop and 3 GiB or more resident. |
| Texify | `model.safetensors` with its tokenizer and config files from [datalab-to/texify](https://huggingface.co/datalab-to/texify) at revision `8f1d761762b3` | 348,670,788 bytes (332.5 MiB) | CC BY-NC-SA 4.0. The [code](https://github.com/VikParuchuri/texify) is GPL-3.0 and archived. | Not recommended. Its licence is non-commercial and share-alike and its code is no longer maintained. |
| Surya OCR 2.5 | The 8-bit quantised GGUF model, the GGUF vision projector and seven tokenizer and config files from [datalab-to/surya-ocr-2.5-gguf](https://huggingface.co/datalab-to/surya-ocr-2.5-gguf) at revision `bb8e8dc4ee1d` | 840,262,818 bytes (801.3 MiB) | Modified OpenRAIL. Use is restricted above 5 million US dollars of revenue or funding except for personal use or research. | A 689-million-parameter page OCR model served by `llama.cpp` on CPU. It is a whole-page model that returns math as KaTeX inside HTML. Expect seconds per crop and 2 GiB or more resident. Use only if page OCR is also in scope and the licence is cleared. |

Start with Pix2Text MFR 1.5 and PP-FormulaNet plus S, then add pix2tex as the older reference. They have permissive licences, small weights and a realistic chance of interactive latency on CPU. Run UniMERNet small only as an accuracy ceiling. Nougat was left out because it reads whole pages and its weights are CC BY-NC 4.0.

## Running a candidate after approval

Keep model runtimes out of the application image. Put each candidate in its own disposable container on the Institute host, built from an official Python image. Mount the weights read-only, use no network after the download, 6 CPUs and a memory limit, and run the harness against the same manifest:

```bash
python3 doc/testing/fixtures/math-benchmark-131.py crops /tmp/math-crops
python3 doc/testing/fixtures/math-benchmark-131.py run /tmp/math-crops/manifest.json \
  --recogniser path/to/adapter.py:Recogniser --option weights=/models/candidate \
  --passes 3 --render --label image=<digest> --label host=<host and limits> --out candidate.json
python3 doc/testing/fixtures/math-benchmark-131-test.py
```

Record the image digest, the package versions, the weight revision and the thread settings in `--label`. Set each candidate's OpenMP and BLAS thread counts to the CPUs it will get in production, then repeat with the #105 crops when they are merged. Handwriting and photographed crops are not covered by the synthetic set.

## Adapters for Pix2Text and PP-FormulaNet (#90)

Two adapters in `fixtures/` run the first two candidates, and two more let them score drawn ink from `fixtures/handwriting-106/cases.json`. The docstrings of the three runnable files give their command lines from the repository root; `stroke-render-90.py` is a helper they import.

| File | What it does | Needs |
| --- | --- | --- |
| `pix2text-90.py` | In-process adapter for Pix2Text MFR 1.5: `--recogniser doc/testing/fixtures/pix2text-90.py:Recogniser --option weights=DIR [--option threads=N]` | `onnxruntime`, `tokenizers`, Pillow, numpy |
| `ppformula-worker-90.py` | `worker` process for PP-FormulaNet plus S, so Paddle stays in its own environment; `--serve PORT` answers stroke requests instead | `paddlepaddle` 3.x, `paddleocr` 3.x; Pillow for `--serve` |
| `stroke-render-90.py` | Draws #134 strokes as a black-on-white image for an image model | Pillow |
| `pix2text-strokes-90.py` | Stroke endpoint for `math-benchmark-131.py strokes --url`, using Pix2Text on the drawn ink | as `pix2text-90.py` |

First results, from a laptop (Ryzen 7 7445HS, CPU only, no container), not the Institute host:

| Recogniser | Rendered match (of 60 crops) | Warm p90 | Peak RSS | Drawn cases, normalised match (of 30) |
| --- | --- | --- | --- | --- |
| Pix2Text MFR 1.5, 6 threads | 55 | 0.43 s | 274 MiB | 4 |
| Pix2Text MFR 1.5, 1 thread | 55 | 0.91 s | 273 MiB | not run |
| PP-FormulaNet plus S, 6 threads | 46 | 0.70 s | 895 MiB | 12 |

The drawn cases are scored by normalised match only, as `strokes` does not render. They are synthetic: the #106 cases draw `x` as two crossing strokes, which Pix2Text reads as `\times`. Repeat these runs on the Institute host and on real handwriting before choosing a model.

## The reader in the handwriting panel (#90)

The panel uses InkTeX v4-Mini (`inktex-v4-mini-onnx-int8.zip` of the [v0.8.0 release](https://github.com/Wosca/inktex/releases/tag/v0.8.0-inktex-v4-mini), 130,775,031 bytes, uploaded again on 24 December 2026 with the same weights, SHA-256 `fc4b95b49ff613b8cc383b80b2db237a8e705ef53eac3c4c307fd781788718a2`). It reads the pen strokes and their drawing together. `recognizer/ink_reader.py` in the module runs it with `onnxruntime` 1.28.0 (later packages send usage data to Microsoft), numpy and Pillow only, and adds what the model does not do: several lines, crossed-out symbols, marks on doubtful symbols and other readings.

**Licence.** The weights are CC BY-NC-SA 4.0: non-commercial use, with credit. The code is MIT. The candidates above with freer weights read the drawn cases far worse, but this needs a maintainer's yes before the panel is turned on.

Measured on 24 December 2026 on 4 cores of a cloud machine, not the Institute host. "Exact" means that every symbol is right, after normalising both sides; rendering was not compared.

| Set | Formulas | Exact | At most one symbol wrong |
| --- | --- | --- | --- |
| Drawn cases of #106, pen strokes | 30 | 26 | |
| CROHME 2019 test, real writing the model was not trained on, as pictures | 400 | 308 (77.0%) | 88.5% |
| CROHME 2013 test, real pen strokes, probably in the model's training data | 300 | 275 (91.7%) | 93.3% |

For comparison on the same sets, `ink2latex` read 32% of 150 CROHME 2019 pictures and 61% of 150 CROHME 2013 formulas, and the larger InkTeX v4 was within one point of v4-Mini on the 400 pictures, in twice the time.

- **Below the bar of 95%.** So the panel stays off by default, and the LaTeX always goes into an editable field with a preview, never straight into the document.
- **Longer is harder.** 86% of formulas of up to 5 symbols were exact, 79% of 6 to 12, 74% of 13 to 25 and 62% of longer ones.
- **What it mixes up.** Capital and small letters of the same shape (c, x), n and m, r and x, 9 and q or g, and a and alpha.
- **Marks.** With the limit of 0.7, 4 of 5 misread formulas have a marked symbol, and so has 1 of 5 right ones. About half of the misread formulas are offered under "It could also be read as".
- **Lines of working.** 71 of 80 stacks of 2 to 4 real formulas came back with the right number of lines.
- **Speed and memory.** Strokes: median 0.14 s, slowest 0.72 s on the drawn cases, about 350 MB. Through the web server: p90 0.46 s.
- **Not read.** Sentences in any language, Hindi, diagrams, tables, chemistry.

Repeat the drawn cases with the panel's reader running:

```bash
python3 doc/testing/fixtures/math-benchmark-131.py strokes --url http://127.0.0.1:3067/ doc/testing/fixtures/handwriting-106/cases.json
```

`case_scratch_out` in `handwriting-106.py` was corrected first: it drew the crossed-out digit over the plus sign instead of after it.

Still wanted before turning the panel on for everyone: 30 to 50 formulas written by volunteers on the Institute's own tablets and phones, and the same run on the Institute host.
