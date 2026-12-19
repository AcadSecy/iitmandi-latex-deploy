# Project health panel on a running editor

The screenshots and recording #49 asks for: the read-only Project health panel from #207, merged into `staging` with #229. They follow the running-editor steps in #207's test plan.

## Environment

- **When:** 10 December 2026.
- **Where:** a disposable server-profile stack in a cloud container with its own Docker. Nothing ran against the test server.
- **Image:** `ghcr.io/acadsecy/iitmandi-latex-server:035cc91963afeb98b784588a8e3c7c56948f3235`. This is `staging` after #88 and #232. It has the panel's production build as shipped; nothing is mounted over it.
- **Compile image:** `iitmandi/texlive-pi:2026.1`, TeX Live 2026.
- **Account:** an LDAP test account on the stand-in glauth directory.
- **Browser:** headless Chromium (Playwright) at 1440 × 900. Screenshots are at 2× scale.
- **Project:** [`fixtures/project-health-49`](fixtures/project-health-49), uploaded as a ZIP. `main-biblatex.tex` was left out, so `main.tex` is the main document.
  - Its structure: three `\include`d chapters, nested `\input` two levels deep and two .bib files. The full compile is 130 pages.
  - Genuine problems:
    - `missing2020` is cited in two files and is in neither .bib file.
    - `sec:nowhere` and `tab:summary` are never defined.
    - `sec:overview` is defined in two files.
    - `shared2019` is in both .bib files.
  - Valid content: citations from both .bib files, and `fig:pipeline` made by the custom `\figlabel` macro.

## Steps and results

Every step passed. The [recording](evidence/issue49-project-health.webm) (33 s, WebM) shows steps 1 to 6 in one run.

1. **Panel after the first compile.** Opening the project compiled it, and the Project health tab showed "Checked the whole log of the last compile." The panel listed:
   - `missing2020` at two locations, with "None of the .bib files the document uses has this key".
   - `sec:nowhere` and `tab:summary`.
   - `sec:overview` under labels defined more than once, with no location.
   - `shared2019` under bibliography keys, at `refs/secondary.bib`, line 9.

   `fig:pipeline` was not reported.

   ![Panel after compile](evidence/issue49-1-panel-after-compile.png)
   ![Labels and bibliography keys](evidence/issue49-1b-panel-labels-and-bib-keys.png)
2. **Undefined reference.** *sections/deep/detail.tex, line 4* opened `detail.tex` with line 4, `Section~\ref{sec:nowhere} does not exist.`, marked.

   ![Undefined reference opened](evidence/issue49-2-undefined-reference-opened.png)
3. **Repeated .bib key.** *refs/secondary.bib, line 9* opened `secondary.bib` at `@article{shared2019,`.

   ![Repeated .bib key opened](evidence/issue49-3-repeated-bib-key-opened.png)
4. **Duplicate label.** *Search the project for sec:overview* opened project search with the key. It found the `\label{sec:overview}` lines in `chapters/methods.tex` and `sections/deep/detail.tex`, plus the comment in `main.tex` that names the key.

   ![Duplicate label in project search](evidence/issue49-4-duplicate-label-in-project-search.png)
5. **Out of date after an edit.** Typing a comment line in `secondary.bib` turned the panel's notice into "You have edited the project since this compile. Recompile to bring this list up to date." with a Recompile button. Recompile from the panel brought back "Checked the whole log of the last compile."

   ![Out of date after an edit](evidence/issue49-5-out-of-date-after-edit.png)
6. **One chapter compiled.** I chose `chapters/introduction` under Compile one chapter. The PDF went to 78 pages, and the panel was marked "Incomplete: this compile does not cover everything." It listed `chapters/methods.tex` and `chapters/results.tex` as not checked, and dropped `tab:summary`, which is in a chapter that was not typeset. Switching back to Whole document and recompiling made the list complete again.

   ![One chapter compiled](evidence/issue49-6-one-chapter-compiled.png)

Logging in, opening the project and compiling worked throughout. The panel never offered to change a file, key or label.

## Release hostname, 11 December

The same project ran on `https://latex.iitmandi.ac.in` with a test account, through the Institute proxy, from a cloud container outside the Institute network ([results](evidence/issue49-release-log-refused.json)).
- The ZIP upload answered 200 and the compile succeeded, 130 pages.
- The panel did **not** reach "Checked the whole log of the last compile". It said "Incomplete: this compile does not cover everything" and "The compile log could not be read, so nothing could be checked."
- It still listed `missing2020`, without a location, and `shared2019`, at `refs/secondary.bib`, line 9. Both come from BibTeX's `output.blg`, which the proxy lets through.
- `sec:nowhere`, `tab:summary` and `sec:overview` were missing, because they come from the compile log.

![Panel on the release hostname: the compile log could not be read](evidence/issue49-release-health-panel-log-refused.png)

The panel behaved as designed: it said it could not read the log, rather than showing an empty list as if nothing were wrong. The cause is the proxy, which answers 403 to every URL ending in `.log`. The same refusal leaves the editor's logs pane empty for every user ([Release hostname checks](release-hostname-checks.md#the-proxy-refuses-the-compile-log)). Once DCS allows the compile log through (#164), the run should be repeated on the release hostname. The project was deleted afterwards.

## Release hostname, 19 December

After #297 added the non-`.log` `/compile-log` alias, the check was repeated on `https://latex.iitmandi.ac.in` (`public/staging` commit `3b61d5f4429c9d4b215265bbe7bce6023533f668`) with the test account and headless Chromium, using a fresh upload of [`fixtures/project-health-49`](fixtures/project-health-49) as a ZIP without `main-biblatex.tex`. The compile succeeded; the panel read the compile log via `/compile-log` (`200` `nginx`, 12,281 bytes) while legacy `.log` URLs still returned `403` Apache unchanged.

Every step passed:

1. **Panel after compile.** The panel reached "Checked the whole log of the last compile." and listed all five planted findings: `missing2020` at `sections/background.tex, line 3` and `chapters/results.tex, line 2`; `sec:nowhere` at `sections/deep/detail.tex, line 4`; `tab:summary` at `chapters/results.tex, line 3`; `sec:overview` under labels defined more than once with project search; and `shared2019` at `refs/secondary.bib, line 9`. `fig:pipeline` was not reported.

   ![Panel after compile on the release hostname](evidence/issue49-live-20261219-1-panel.png)
2. **Undefined reference.** Clicking the finding opened `sections/deep/detail.tex` at line 4 with `Section~\ref{sec:nowhere} does not exist.`.

   ![Undefined reference opened](evidence/issue49-live-20261219-2-undefined-reference.png)
3. **Repeated .bib key.** Clicking the finding opened `refs/secondary.bib` at `@article{shared2019,` (line 9).

   ![Repeated .bib key opened](evidence/issue49-live-20261219-3-repeated-bib-key.png)
4. **Duplicate label.** Duplicate-label search opened Project search with `sec:overview`, finding `\label{sec:overview}` in `chapters/methods.tex` and `sections/deep/detail.tex` plus the comment in `main.tex`.

   ![Duplicate label in project search](evidence/issue49-live-20261219-4-duplicate-label-search.png)
5. **Out of date after an edit.** Editing `refs/secondary.bib` showed "You have edited the project since this compile. Recompile to bring this list up to date." and Recompile from the panel restored "Checked the whole log of the last compile.".

   ![Out of date after an edit](evidence/issue49-live-20261219-5-out-of-date.png)
6. **One chapter compiled.** Compiling `chapters/introduction` showed "Incomplete: this compile does not cover everything.", listed `chapters/methods.tex` and `chapters/results.tex` as unchecked and dropped `tab:summary`. Switching back to Whole document and recompiling restored the complete list.

   ![One chapter compiled](evidence/issue49-live-20261219-6-one-chapter.png)

The project was deleted afterwards (`200`, no longer listed).

## Not covered here

- A parser-backed index that could prove both locations of a duplicate label. It stays out of scope, as #207 says.
