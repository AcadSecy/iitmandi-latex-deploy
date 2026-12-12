# LaTeX spelling context and local grammar feasibility

The editor already runs spelling in a browser Hunspell worker using dictionaries loaded from the application asset path. The project stores the selected spellcheck language and `LearnedWordsManager` stores learned words as a per-account preference. Learning a word applies to that account across its projects. It does not change shared source or another collaborator's dictionary. The dictionary catalog includes multiple English variants, Hindi and other language options. The existing browser test suite defines suggestion cases for ten locale variants. Deployment still needs a check that the corresponding dictionary assets load.

## Reproduction and change

A synthetic parser fixture tested ordinary and bold prose, LaTeX commands, citation keys, labels, `\url`, inline math, inline verbatim, a verbatim block, `\texttt` and a plain URL. Baseline checks found two gaps. Code set in `\texttt{}` and bare URLs were included in the candidate words sent to Hunspell. The other checked contexts retained the expected behavior.

The proposed change uses the parser's existing exclusion rule for the `\texttt` argument. It identifies common bare URL ranges on the source line and filters overlapping word candidates from both `Intl.Segmenter` and the regex fallback. Ordinary words before and after the URL keep their source offsets. The worker, dictionary routes, project setting and preference scope are unchanged.

The 11 focused spelling/cache tests pass with regression coverage for both segmentation modes. The baseline language-selector fixtures and seven learned-word backend tests also passed. These tests exercise the candidate-word pipeline and preference operations.

## Running editor

The Institute amd64 test stack ran the cached `0cf789ca` server with synthetic accounts and a locally built frontend containing `def0f85f` and `2e63539d`. An initial run on the cached image reproduced the `\texttt` and bare URL highlights. The test bundle skipped those contexts along with command arguments, labels, citation keys, explicit URLs, math and verbatim. The published image was checked later; see [Published image, 11 December](#published-image-11-december).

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

### Published image, 11 December

Both fixes were checked in the image CI published for `staging` at `aa8c2a5` (`ghcr.io/acadsecy/iitmandi-latex-server:aa8c2a555a830a1d9c8b56a28309f8246bd816c3`). It ran on a disposable server-profile stack in a cloud container, signed in as a stand-in directory account. The browser was headless Chromium through Playwright, 1280 × 800. [`fixtures/spelling-48.mjs`](fixtures/spelling-48.mjs) makes its own project, types `The adress of the hyperplasmotron is here.` and runs every check below. All 14 passed ([results](evidence/issue48-spelling-aa8c2a5.json)).

| Key | Cursor | Opened |
| --- | --- | --- |
| Ctrl+Space | inside `adress` | spelling menu: dress, address, a dress, … |
| Ctrl+Space | at the end of `adress` | spelling menu |
| Ctrl+Space | at the end of `Another line.` | autocomplete |
| Alt+Space | inside `adress` | spelling menu |
| Alt+Space | at the end of `adress` | spelling menu |
| Alt+Space | at the end of `Another line.` | autocomplete |

**Removal of a word learned in an earlier session:**
1. "Add to dictionary" on `hyperplasmotron` removed its underline.
2. After the project was reopened, the word was still accepted and the dictionary listed it.
3. Removing it there underlined it again in the open editor 114 ms later, without a reload. An earlier run of the same steps took 121 ms.
4. After the project was reopened once more, the word was still underlined.

The menu opened by right-click looked the same in the dark and light overall themes.

| Alt+Space in a flagged word | Dictionary before removal | After removal, no reload |
| --- | --- | --- |
| ![Alt+Space opens the spelling menu on adress](evidence/issue48-1-alt-space-in-word.png) | ![Edit Dictionary lists hyperplasmotron](evidence/issue48-2-dictionary-before-removal.png) | ![hyperplasmotron underlined again](evidence/issue48-3-after-removal-no-reload.png) |

| Dark theme | Light theme |
| --- | --- |
| ![The spelling menu in the dark theme](evidence/issue48-4-menu-dark.png) | ![The spelling menu in the light theme](evidence/issue48-5-menu-light.png) |

**CI.** Run [48724898929](https://github.com/AcadSecy/iitmandi-latex-deploy/actions/runs/48724898929) used `cypress_only` on `staging` at `aa8c2a5`. All 7 component specs passed, 87 tests in all. Among them were the three spelling tests:
- flags a learned word again as soon as it is removed;
- opens the menu with Ctrl+Space in a flagged word;
- opens the menu with Alt+Space in a flagged word.

This was not the Institute test stack, which this environment cannot reach. The image is the one the host deploys.

### Release hostname, 11 December

The same fixture then ran on `https://latex.iitmandi.ac.in` itself, through the Institute proxy, signed in as an LDAP test account. It ran with `LATEX_PREVIEW_ALLOW_REMOTE=1`, and its project was deleted at the end. All 15 checks passed ([results](evidence/issue48-spelling-release-hostname.json)).
- **Shortcut:** the six rows of the table above gave the same results.
- **Removal:** the removed word was underlined again **424 ms** later, without a reload. That is slower than on the loopback stack, because the request goes through the proxy, but well inside the 5 s the check allows.
- **Themes:** the menu opened in both the dark and the light theme. The account's theme was put back afterwards.

![Edit Dictionary on the release hostname](evidence/issue48-release-dictionary-before-removal.png)

## Checks for the remaining review list

The review asked for language switching, the personal dictionary, the suggestion menu and responsiveness on a long document. Two new mocha test files cover the editor side, a backend test covers whose dictionary changes, and a benchmark covers long source. The tests run in the frontend and backend lists on every pull request.

- `test/frontend/features/source-editor/extensions/spelling/latex-contexts.test.ts` checks the words sent to the dictionary for 30 lines of LaTeX, with the word pattern and with `Intl.Segmenter`. It checks each word's offset against the source, and that a pasted line of 1,000 links keeps the 1,000 words between them.
- `test/frontend/features/source-editor/extensions/spelling/spelling-extension.test.tsx` runs the spelling extension in an editor with a stand-in for the Hunspell worker.
- `test/unit/src/Spelling/SpellingController.test.mjs` checks the learn and unlearn routes.

| Review item | Checked by | Result |
| --- | --- | --- |
| Language switching | Extension test | The old language's marks go at once and an open menu closes. The text is checked again with the new language's dictionary, and nothing comes from the old language's cache. Turning spelling off removes the checker, so an edit afterwards sends nothing. |
| Add a word | Extension test | "Add to dictionary" posts `/spelling/learn`. The marks for the word and its capitalised form go at once, the worker is told, and the visible text is checked again. |
| Remove a word | Extension test | The dictionary dialog posts `/spelling/unlearn`, and the open editor marks the word again without a reload. |
| Reload and other projects | Code and the running-editor run above | The editor page loads learned words for the session's user (`ProjectController`, `getUserDictionary(userId)`). An anonymous visitor gets none. The run above saw a learned word survive a reload and carry over to the same account's second project. |
| Right user | Controller test | Both routes change the signed-in user's dictionary. A body that names another user is refused when request validation is enforced, and ignored while it only logs. |
| Keyboard | Extension test | Ctrl+Space and Alt+Space open the menu on a flagged word and leave the keys to other bindings elsewhere. Focus moves to the menu once the suggestions are in. The arrow keys and Enter pick a suggestion or "Add to dictionary". Escape and Tab close the menu and return focus to the editor. |
| Light and dark themes | Running-editor runs above | Suggestions showed in both themes, on the cached image and on the published `aa8c2a5` image. The menu uses the shared dropdown styles. The underline colour is upstream's fixed `red`, which this work does not change. |
| 120+ pages, URL-heavy lines | Benchmark below | About 1 ms of word extraction per visible screen, at the start, the middle and among links. |

Both dictionary routes are POST, and the tests check the method, so the Institute proxy's refusal of PUT and DELETE (#231) does not affect them.

Each of eight deliberate breaks made at least one of the two frontend files fail: re-enabling `\texttt`, dropping the URL filter, a shortcut that does nothing, keeping marks on a language change, ignoring a removal from the dialog, Tab not closing the menu, the menu not taking focus, and no recheck after a dictionary change.

## Long document benchmark

`scripts/spelling/benchmark.js` generates a fixed LaTeX source. It is 2,034 lines and 522 KiB, which pdflatex sets as 181 pages: 145 of prose with citations, references, math, `\texttt`, a line of links every page or so and some verbatim, then 36 pages of link lines and one pasted line of 300 links. The script times the steps the editor takes for a check, with Node 24.22.3 on a shared 4-CPU Xeon at 2.30 GHz. Each figure is the median of five runs, with the slowest in brackets.

```sh
cd services/web
yarn node scripts/spelling/benchmark.js --tex /tmp/long.tex  # then pdflatex /tmp/long.tex
```

| Step | Word pattern | `Intl.Segmenter` |
| --- | --- | --- |
| Parse the whole source, once | 76 ms | |
| Words of a 50-line screen at the start | 1.42 ms (1.46) | 1.13 ms (1.33) |
| Words of a 50-line screen in the middle | 1.08 ms (1.37) | 1.22 ms (1.32) |
| Words of a 50-line screen of links | 0.66 ms (44) | 0.76 ms (0.95) |
| Words of the pasted line of 300 links | | 0.78 ms (0.93), 300 words; 0.48 ms and 1,752 words without the URL filter |
| Words of the whole document | 44 ms (61); 24 ms without the URL filter | 47 ms (82); 40 ms without the URL filter |

With the committed Hunspell WebAssembly build and the `en_US` dictionary, loading took 320 ms, once a session. Checking the 167 distinct words of the whole document took 0.39 ms and flagged only the planted misspellings: five words, each in lower case and capitalised. On the screen of links, the 76 distinct words left by the URL filter took 0.05 ms and none was flagged. Without the filter, 189 distinct words gave 96 flags, all of them pieces of links.

The editor checks only the visible lines, one second after typing stops, and skips words it has already checked, so a check on this document costs around a millisecond plus the dictionary lookups for new words. The URL filter about doubles the cost of extracting every line of the document, which the editor never does in one go. An earlier run on the same machine was up to about a third faster, so treat the figures as an order of magnitude. Node is not a browser: the running-editor run above measured 1.29 to 1.30 s from an edit to its underline on a 2,416-line source, almost all of it the one-second wait.

## Noise still to fix

Found while writing the context tests. Left for a follow-up, because each needs its own decision on what counts as prose:

- Email addresses are checked: the word pattern splits `someone@example.org` into words, and `Intl.Segmenter` keeps the domain as one word.
- The label in `\hyperref[sec:label]{link text}` is checked along with the link text. Only the text should be.
- The arguments of `\path{}` and `\nolinkurl{}` are checked.
- File names in prose, such as `main.tex`, are checked.
- Units and lengths are checked. With `Intl.Segmenter`, `\hspace{2cm}` gives `2cm`, which Hunspell flags. The units in `\si{kg.m.s^{-2}}` are sent too, although `cm` and `kg` on their own are accepted.
- With `Intl.Segmenter`, numbers in optional arguments, such as the `4` in `\cite[p.~4]{key}`, are sent to the dictionary. Hunspell accepts plain numbers, so these cost a lookup but show no mark.

## Local grammar option

Grammar stays off for the first release, and no text goes to an outside service. [grammar-feasibility-48.md](grammar-feasibility-48.md) measures two local options on the same LaTeX: LanguageTool as a server next to the app, and Harper in the browser. It covers licence, accuracy, resources, the go/no-go (no grammar in this release; a LanguageTool pilot after launch, off by default) and the follow-up estimate.
