# Local grammar checking: feasibility (#48)

#48 asks for a comparison of locally hosted grammar checkers, their licence and
resource costs, a go/no-go and a bounded follow-up estimate, with no external
API. Two options were measured on the same LaTeX:

- **LanguageTool**, a Java server run as a container next to the app;
- **Harper**, a WebAssembly checker that runs inside the student's browser.

Spelling is out of scope: the editor's Hunspell checker already handles it,
and the false-positive fix for it is #76.

**Recommendation:** **no-go for this release; go for a pilot after launch,
using LanguageTool**, off by default, as estimated below.

- LanguageTool finds more of the errors students make.
- It keeps phones light: Harper would add an 8 MB download and 240–380 MiB of
  memory to every editor tab.
- Its cost on the server is about 0.8 GB of RAM and roughly one CPU at
  pilot load.

Measured on 10 December 2026, from `a7c5ad4`, in a cloud container (4 CPUs,
16 GB). Nothing was run on the Institute server.

## Versions and licences

| | LanguageTool | Harper |
| --- | --- | --- |
| Version | 6.8 (server, build 25 Nov 2026), OpenJDK 17 | 3.2.0 (`harper.js`) |
| Licence | LGPL-2.1. It would run unmodified, as a separate service, so it does not affect the app's own licence. | Apache-2.0 |
| Where it runs | A container next to the app, on the internal network | In the browser, as WebAssembly |
| Image or download | `erikvl87/languagetool` image, 1.2 GB (a community image; a pilot should build its own from the official release) | 20.6 MB WebAssembly, 8.4 MB gzipped, per browser (then cached) |
| Languages | English and about 30 others, including German, French and Spanish | English only (American, British, Australian, Canadian and Indian) |
| Text leaves the browser | Only to our own server | No |
| Outside services | None. It answered checks in a container with no network at all (`--network none`). Its answers carry a "premium" hint, which the editor would not show. | None |

## Accuracy

**Seeded errors.** [`seeded-48.tex`](fixtures/grammar-48/seeded-48.tex) is a
lab report with 15 errors of the kinds students make, listed in
[`expected-48.json`](fixtures/grammar-48/expected-48.json). The prose is
mixed with citations, references, inline and display math, `\texttt`, a URL,
a figure, a table, a list and a code listing. The listing repeats "the the" on
purpose; it must not be flagged.

| Seeded error | LanguageTool | Harper |
| --- | --- | --- |
| 1 "The results shows" | found | — |
| 2 "a experiment" | found | found |
| 3 "Its important" | found | — |
| 4 "less samples" | found | — |
| 5 "discuss about" | found | found |
| 6 "informations" | found | found |
| 7 "Each of the students have" | found | — |
| 8 "more better" | found | found |
| 9 "could of been" | found | found |
| 10 "there results" | — | found |
| 11 "we presents" | found | found |
| 12 "an unique" | found | found |
| 13 "One of the main reason" | — | found |
| 14 "Several researches" | — | — |
| 15 "the the same" | found | found |
| **Found** | **12 of 15** | **10 of 15** |
| Other grammar findings in the fixture | 0 | 0 |

LanguageTool's misses are mostly what its optional n-gram data catches
(there/their). That data is 8 GB for English and was not tried. Harper misses
the agreement and its/it's errors at the start of a sentence.

**False alarms on clean prose.** Every `.tex` file of the IIT Mandi templates
was checked: 872 words of prose in 16 files.

| Grammar findings | LanguageTool | Harper |
| --- | --- | --- |
| Checker mistakes | 3: "B.Tech" twice, a bibliography format line | 2: "Ph.D.", "Questions?" |
| Prose extraction mistakes | 1 (a custom macro dropped) | 1 (math after "Solution.") |
| Style hints | 1 (three list items start with "What") | 0 |
| **Total** | **5** | **3** |

Both checkers need an ignore list for Indian academic abbreviations (B.Tech,
M.Tech, Ph.D.). LanguageTool also flags British spellings under `en-US`, and
Harper under its American dialect. A pilot should default to British English
for LanguageTool (`en-GB`) and Indian English for Harper.

**Why the prose has to be separated first.** Sent as raw LaTeX, the same
fixture gave:

- LanguageTool: 7 false grammar findings and 25 spelling findings;
- Harper: 23 false grammar findings and 19 spelling findings.

Both checkers worked from the prose extraction described below.

## Speed and memory

**Long document.** 39,000 words, about 120 pages, built from this
repository's own docs ([`make-long.py`](fixtures/grammar-48/make-long.py)):
1,036 paragraphs, with headings, code blocks, inline code and links.

Each checker ran warm, one request at a time. "One paragraph" is what an
editor would send after an edit.

| | LanguageTool | Harper |
| --- | --- | --- |
| Start | 2.3 s until it answers | 1.5 s to load the WebAssembly |
| One paragraph, median | 45 ms | 9 ms |
| One paragraph, 95th percentile | 102 ms | 50 ms |
| One paragraph, slowest | 1.7 s | 166 ms |
| All 1,036 paragraphs one after another | 55 s | 16 s |
| The whole document in one request | 17.9 s | 26.8 s |
| Memory | 400 MiB idle, 790 MiB peak, with the image's default `-Xmx512m` | 240 MiB more in the process after loading, 380 MiB after the run |
| CPU | Up to 3.3 cores while checking without pause | The student's own device |

What this means:

- **Paragraph by paragraph.** Both are fast enough to check the paragraph
  being edited after a short pause in typing.
- **Opening a long thesis.** Neither should check the whole document at once.
  Visible paragraphs come first, then the rest in the background, as Hunspell
  does now.
- **Server load.** Rough estimate: 50 people typing, each paragraph checked
  2 s after they stop. That is about 10–20 checks a second at about 50 ms of
  server time each, roughly one CPU on top of compiles. The server has 8 CPUs,
  4 compile slots and 8 GiB for the app. LanguageTool would need its own
  memory and CPU limits so that it cannot slow compiles. The load test (#22)
  can measure it.
- **Phones.** For Harper, every tab pays the download and the memory. On a
  phone (#27) that is the main cost, and the reason this recommendation
  prefers the server.

## How the prose is separated

[`latex-mask.mjs`](fixtures/grammar-48/latex-mask.mjs) splits LaTeX into
prose and markup. LanguageTool takes this as its `data` annotation, and maps
its findings back to positions in the source by itself. Harper gets the prose
as one string, with a map from each character back to the source.

- **Kept as prose:**
  - headings and captions, followed by a paragraph break;
  - the text inside `\emph`, `\textbf` and `\footnote`;
  - the text of `\href`;
  - list items.
- **Replaced by a short stand-in:**
  - math, `\texttt` and URLs become "value" or "item". The stand-in starts
    with the same sound as the content, so "a" or "an" before it stays right:
    "an $n$" reads as "an item", "a $k$" as "a value";
  - references become "1" and citations "[1]".
- **Dropped:**
  - comments;
  - `verbatim`, `lstlisting`, `minted` and the math environments;
  - labels and `\includegraphics`;
  - table column specs and unknown commands.
- **Rules turned off:**
  - LanguageTool: `WHITESPACE_RULE` and `CONSECUTIVE_SPACES`;
  - Harper: `Spaces`, `NoFrenchSpaces` and `OxfordComma`.

  LaTeX ignores repeated spaces, and the Oxford comma is a style choice.

The editor would not use this script. It already parses LaTeX for Hunspell
(`getNormalTextSpansFromLine` in
`frontend/js/features/source-editor/utils/tree-operations/text.ts`), but line
by line. Grammar needs whole sentences, so the pilot adds a paragraph-level
extraction on the same parse tree. Two of the eight false alarms above came
from this script's simpler parsing.

## Go/no-go

**No-go for this release.** It is not in the launch scope, every launch gate
comes first (#94), and nothing in the release needs it.

**Go for a pilot after launch with LanguageTool,** off by default and turned on
per user in the editor settings, under these conditions:

- The browser never talks to LanguageTool directly. The web app proxies
  `/project/:id/grammar` to the container on the internal network. It requires
  a signed-in user, rate-limits requests and never logs the text.
- The container has no published port and no outbound network, with memory
  and CPU limits; for example 1.5 GiB and 1 CPU, to be confirmed by the load
  test.
- Default `en-GB`, plus an ignore list for Indian academic abbreviations and
  the user's learned words.
- Underlines are a different colour from spelling, each with the rule's
  message and its suggestions. Applying a suggestion edits only the prose span.

If the server cannot spare the memory or CPU, Harper is the fallback. It
needs no server, at the cost on phones described above.

## Follow-up estimate

About 7 engineering days, for one person who knows the editor code:

| Part | Days |
| --- | --- |
| Paragraph-level prose extraction from the editor's parse tree, with tests on the seeded fixture | 2 |
| CodeMirror lint layer: underlines, message and suggestions, keyboard access, light and dark themes | 2 |
| Web proxy route with rate limit, settings toggle and language choice | 1 |
| LanguageTool service in `deploy/server/docker-compose.yml`, limits, monitor check, smoke row | 1 |
| Load test with grammar on, and the evidence for the issue | 1 |

## Reproducing

```
cd "$(mktemp -d)" && npm init -y >/dev/null && npm install harper.js@3.2.0
cp /path/to/repo/doc/testing/fixtures/grammar-48/* .
docker run -d --name lt -p 127.0.0.1:8010:8010 erikvl87/languagetool:latest
node check.mjs --expected expected-48.json seeded-48.tex      # seeded errors
node check.mjs --raw --expected expected-48.json seeded-48.tex # without separating prose
node check.mjs /path/to/repo/services/web/modules/iitmandi-templates/templates/*/*.tex \
  /path/to/repo/services/web/modules/iitmandi-templates/templates/thesis/*/*.tex
python3 make-long.py /path/to/repo > long.tex && node long.mjs long.tex
docker rm -f lt
```

`check.mjs` prints every finding as JSON, with its rule, category and text,
and whether it hit a seeded error. Spelling findings are counted separately.
