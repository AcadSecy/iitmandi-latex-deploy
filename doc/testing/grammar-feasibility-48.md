# Local grammar checking feasibility

**Decision:** No-go for grammar checking in the first release. Grammar stays off, and no text goes to an outside service. A bounded spike, English only and isolated, is worth two engineering days if the maintainers want grammar later. Enabling it for users would then take another six to ten days, plus a share of each LanguageTool upgrade.

## What exists now

Spelling runs in each browser. A Hunspell WebAssembly worker checks the words the LaTeX parser selects (see [spellcheck-context-48.md](spellcheck-context-48.md)), so the server does no text processing for it. There is no grammar checking. This work adds none and calls no outside service.

## LanguageTool as the local option

LanguageTool is an open-source grammar and style checker for more than 20 languages that can run entirely on our own hardware. Its standalone download includes an HTTP server. Checks go to it as `POST /v2/check`, so the Institute proxy's refusal of PUT and DELETE (#231) does not matter. [Project](https://github.com/languagetool-org/languagetool) · [HTTP server](https://dev.languagetool.org/http-server).

- **Licence.** The code is LGPL 2.1 or later. We would run it unmodified as a separate service beside the AGPL application, not linked into it, so the LGPL does not reach our code. Shipping LanguageTool inside an image still means passing on its notices and offering its corresponding source, and a patched copy would need our patched source. The language data it bundles (dictionaries, disambiguation and rule files) carries per-language notices. Read those for each language we ship, and have the Institute confirm, before publishing an image.
- **Rules.** The local server has only the open-source rules. The extra rules of the hosted Premium service are not available offline. The public API at `api.languagetool.org` sends text to a third party and is out of scope.
- **Not measured here.** This environment cannot reach the LanguageTool download site, so the costs below are planning figures to confirm in the spike, not measurements.

## Resources

| Cost | What to expect | Where it lands |
| --- | --- | --- |
| Memory | A Java process. Plan for a 1 to 2 GiB container limit for English without n-gram data, and measure it. | The Institute server: an LXC guest with 48 CPUs and 61 GiB RAM ([disk-runway-118.md](disk-runway-118.md)). Memory is the cost to watch. |
| Disk | The standalone server is a few hundred megabytes. Optional English n-gram data, which improves commonly-confused-word rules, adds several gigabytes. Start without it. | The image and one volume |
| CPU | Grows with text length and the number of rules for the language. Every request parses its text again. | Shared with compiles, so capped |
| Upkeep | LanguageTool releases a few times a year. Each upgrade means a new image, the spike's checks run again, and a rule-change review. | Maintainer time |

Spelling processes no text on the server. Grammar would be the first editor feature that does, as people type.

## Isolation and privacy

- Run it as its own container on an internal Docker network with no route out, not published on the host, with a read-only filesystem and a memory limit. Only the web service can reach it.
- The browser never calls LanguageTool directly. A web route checks the session and the project's write access, then forwards prose only. The route caps each request's size (a few paragraphs), each user's request rate and the number of requests in flight. It drops stale requests and times out quickly.
- Off by default at two levels: the deployment setting that enables the route, and a per-user setting that starts off. No text is logged, by the route or by LanguageTool.
- No external API by default, or as an option: the only setting is the internal address of our own container.

## How it would fit the editor

- Reuse the spelling parser's prose spans. They already skip commands, keys, labels, math, code, `\texttt` and URLs, and the tests in `latex-contexts.test.ts` cover that.
- Send each changed paragraph with its offsets, or use the `data` form of `/v2/check`, which marks LaTeX as markup and prose as text. Either way the matches have to map back to exact source positions. The spike checks this on real source.
- Show matches as a separate lint layer from the spelling marks. Check only the visible part, wait longer after typing than spelling's one second, and cancel requests the user has typed past. Every label uses `__appName__` where it names the product, and colours use the existing semantic tokens.

## Bounded spike (two days)

1. Run the standalone server in the isolated container on the Institute test stack, with English only and no n-gram data. Record image size, start time, and idle and loaded memory.
2. Send it the prose spans of the long source from `scripts/spelling/benchmark.js` and of a few consenting authors' theses or synthetic technical text. Measure p50 and p95 latency per paragraph at 1, 5 and 20 concurrent requests.
3. Count false positives per 1,000 words on technical prose. Check that every match maps back to the right source position.

**Go only if** p95 stays under one second per paragraph at the expected concurrency, memory fits beside the compile load, and false positives are rare enough that people would leave the feature on. The maintainers set the last threshold from the spike's sample.

**If go, six to ten days:** the proxied route with its limits and tests (two to three), the editor lint layer, setting and tests (three to five), and the compose service, health check, documentation and a staging trial (one to two). Other languages each need their own false-positive check.

## Alternative not evaluated

Harper is an English-only grammar checker under the Apache 2.0 licence. It also runs in the browser as WebAssembly, so like Hunspell it would need no server. It was not tried here. If memory on the server is the blocker, add it to the spike for comparison.
