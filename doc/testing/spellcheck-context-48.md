# LaTeX spelling context and local grammar feasibility

The editor already runs spelling in a browser Hunspell worker using dictionaries loaded from the application asset path. The project stores the selected spellcheck language and `LearnedWordsManager` stores learned words as a per-account preference. Learning a word applies to that account across its projects. It does not change shared source or another collaborator's dictionary. The dictionary catalog includes multiple English variants, Hindi and other language options. The existing browser test suite defines suggestion cases for ten locale variants. Deployment still needs a check that the corresponding dictionary assets load.

## Reproduction and change

A synthetic parser fixture tested ordinary and bold prose, LaTeX commands, citation keys, labels, `\url`, inline math, inline verbatim, a verbatim block, `\texttt` and a plain URL. Baseline checks found two gaps. Code set in `\texttt{}` and bare URLs were included in the candidate words sent to Hunspell. The other checked contexts retained the expected behavior.

The proposed change uses the parser's existing exclusion rule for the `\texttt` argument. It identifies common bare URL ranges on the source line and filters overlapping word candidates from both `Intl.Segmenter` and the regex fallback. Ordinary words before and after the URL keep their source offsets. The worker, dictionary routes, project setting and preference scope are unchanged.

The 11 focused spelling/cache tests pass with regression coverage for both segmentation modes. The baseline language-selector fixtures and seven learned-word backend tests also passed. These tests exercise the candidate-word pipeline and preference operations.

## Running editor

The Institute amd64 test stack ran the cached `0cf789ca` server with synthetic accounts and a locally built frontend containing `def0f85f` and `2e63539d`. An initial run on the cached image reproduced the `\texttt` and bare URL highlights. The test bundle skipped those contexts along with command arguments, labels, citation keys, explicit URLs, math and verbatim. The published candidate image still needs validation.

- A project using `en_US` loaded the Hunspell worker, WASM and dictionary assets. The editor listed 72 dictionaries. Right-clicking `adress` offered `address` on the light and dark themes.
- Learning `hyperplasmotron` applied immediately, survived reload and carried over to a second project owned by the same account. A separate account still flagged it. Removing the entry through the editor dictionary took effect after reopening the project. The open editor did not re-underline the word in this run.
- On a 2,416-line source fixture, three edits inside the visible document body took 1,297 ms, 1,295 ms and 1,291 ms from insertion to underline. These samples include the editor's one-second check delay.
- The headless run opened the suggestions by right-click and dismissed them with Escape. Neither Ctrl+Space nor Alt+Space opened the menu in this run. The expected behaviour and the cause of the late re-underline are below.

## Shortcut and dictionary removal

**Shortcut.** Ctrl+Space and Alt+Space are meant to open the spelling menu when the cursor is inside an underlined word or at either end of it, in the visible part of the document (`context-menu.tsx`). Anywhere else the same keys open autocomplete. Right-click opens the menu on the word under the pointer, and Shift+right-click leaves it to the browser. On macOS, Ctrl+Space may be taken by the system's input-source shortcut before the editor sees it.

They never opened the menu, as the headless run above found. The spelling keymap was bound at the highest precedence, but so is the reference picker's (`reference-picker-keybinding.ts`, loaded for every editor through `autoCompleteExtensions`). CodeMirror runs all keymaps inside one keydown handler, in precedence order and then in the order they were added. The reference picker is added first, through the autocomplete extensions, and its Ctrl-Space and Alt-Space always open autocomplete and report the key handled. The spelling shortcut is now a keydown handler of its own at the highest precedence. It runs before every keymap and returns false outside a flagged word, so the reference picker and autocomplete keep the keys everywhere else.

Checked in Chromium (Playwright) with the pinned `@codemirror/view` 6.38.6, an earlier highest-precedence keymap in the reference picker's place, and the cursor in a flagged word and elsewhere:

| Spelling shortcut as | Ctrl+Space in the word | Alt+Space in the word | Either key elsewhere |
| --- | --- | --- | --- |
| keymap (before) | autocomplete | autocomplete | autocomplete |
| keydown handler (now) | spelling menu | spelling menu | autocomplete |

`codemirror-editor-spelling-learned-words.spec.tsx` opens the menu with each key with the cursor at the end of a flagged word. Its first CI run failed for that reason, so the test catches the bug.

**Removing a learned word.** Removing a word in the dictionary modal posts `/spelling/unlearn`, then the editor tells the Hunspell worker to remove the word and rechecks the visible lines with an empty cache. The recheck ran, but the worker still accepted the word. Words learned in an earlier session reached the worker in `extra.dic`, which `Hunspell_add_dic` loads as a second dictionary. `Hunspell_remove` changes only the main dictionary: it returns success and the word stays accepted until the project is reopened. Words learned in the same session go in through `Hunspell_add` and were removed at once. That matches the run above, where the word had been learned and the page reloaded before it was removed.

Checked against the committed `hunspell.wasm` in Node, with a three-word main dictionary:

| Learned word added through | Accepted before removal | Accepted after `Hunspell_remove` |
| --- | --- | --- |
| `extra.dic` (`Hunspell_add_dic`) | yes | yes |
| `Hunspell_add` | yes | no |

The worker now loads learned words with `Hunspell_add` one at a time and keeps `extra.dic` for the built-in word list only. Both ways accepted and refused the same forms in the same check (lower case, capitalised, all capitals, `LaTeXify` but not `latexify`, and accented `naïveté`), so only removal changes. The component test learns a word before the editor starts, removes it with the event the modal sends, and expects it underlined again without a reload.

**Still to check on a running editor.** The Cypress test runs in CI with `cypress_only`. The published candidate image is still unchecked: pull requests build the image without publishing it, so it needs a manual Server image run on this branch, then the shortcut and removal checks above on the Institute test stack.

## Local grammar option

LanguageTool's open-source distribution provides a locally hosted HTTP grammar server. Its repository uses LGPL-2.1; review bundled dictionaries, rule assets and distribution notices separately. A server adds a JVM, language data and a per-request parsing cost, while the current Hunspell checks run in each browser and do not require server-side text processing. Local grammar would still need parser-selected prose with a reliable offset map and a strict size and concurrency cap. The browser and server performance, supported languages on the installed rule set and false positives on technical prose are unmeasured. [Project and license](https://github.com/languagetool-org/languagetool) · [Local HTTP server](https://dev.languagetool.org/http-server).

**Decision:** Keep grammar disabled for the first release. Estimate one to two engineering days for an isolated English-only grammar spike on synthetic text. Measure startup RAM, per-request CPU, p95 latency and parser-offset accuracy before choosing capacity or proposing an editor preview. Keep processing on Institute infrastructure if a pilot is approved. The existing spelling and local compile diagnostics remain available independently.
