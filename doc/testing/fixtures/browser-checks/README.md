# Browser checks

Small scripts that do in a browser what people do in the portal, and say PASS or FAIL for each thing they look at. Each one signs in with test accounts, makes the projects it needs and removes them at the end.

**Run them against a test copy only, never against the live site.** They make and delete projects, invite people and start many conversions and compiles.

## What each one checks

| Script               | Accounts               | What it checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| -------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `desktop.mjs`        | owner                  | One person's desktop session in Chromium, Firefox and WebKit: create a project from the Example project template, type, compile, open the PDF, jump from PDF to source and back, switch to Visual and back, search and replace, upload a picture, add a comment, download the PDF and source ZIP, rename, copy, trash and permanently delete the project                                                                                                                                  |
| `word.mjs`           | owner                  | Six Word files become projects with a PDF. The review can be cancelled and leaves nothing. Two pictures of one name stay two. A project is exported to Word, HTML and Markdown                                                                                                                                                                                                                                                                                                            |
| `share.mjs`          | owner, second, invited | "Get a new link" ends the old view link and the open session of whoever used it. The invited person keeps the project and can still write. Runs in Chromium and Firefox                                                                                                                                                                                                                                                                                                                   |
| `import-share.mjs`   | owner, second, invited | Import three projects from one ZIP, then invite two accounts and an address with no account. Check the results, repeated sends, keyboard, and access after joining. Take pictures at 1280 and 360 pixels in light and dark.                                                                                                                                                                                                                                                               |
| `together.mjs`       | owner, invited         | An endless compile stops when asked and the next one runs. A file that is taken back from the history opens by itself on the other person's screen, and what they write then is kept. A project is deleted while files are uploaded, and the storage figure stays right                                                                                                                                                                                                                   |
| `reject.mjs`         | owner, invited         | Two people reject the same suggested deletion, 0 to 500 ms apart. The word comes back once. Runs in Chromium and Firefox                                                                                                                                                                                                                                                                                                                                                                  |
| `connection.mjs`     | owner, invited         | Two people type in one file while one loses the connection four times, for 1 to 8 seconds. Every word is there once for both, also after a reload. `CHECK_DISTURB` holds commands, one on each line, that it runs while both are typing, such as a restart of Redis. Runs in Chromium and Firefox                                                                                                                                                                                         |
| `view-link.mjs`      | owner, second, invited | Somebody who came in with a view link, or with an edit link from earlier, tries 49 requests that change the project or show who is in it, and six changes over the live connection. All are refused and the project stays the same. Also: logged out, sharing off and on, copying, and invited people who open the links                                                                                                                                                                  |
| `history.mjs`        | owner                  | Label a version, take back one file with Hindi text, a deleted file, an old picture and the whole project, and undo it. The files are compared byte for byte. Runs in Chromium and Firefox                                                                                                                                                                                                                                                                                                |
| `phone.mjs`          | owner                  | The editor, its menus, the project list and an import error at 360, 390, 412, 500 and 768 pixels, in Chromium and in WebKit as an iPhone 14. Nothing is cut off at the sides. Skipped in Firefox because Playwright's Firefox does not support `isMobile`                                                                                                                                                                                                                                 |
| `keyboard.mjs`       | owner                  | Typing while the keyboard takes the lower part of the screen. Chromium checks 360 and 412 pixels by making the page shorter, as in Chrome on Android. WebKit (`CHECK_BROWSER=webkit`) checks an iPhone 14 by making `window.visualViewport` shorter and shifting `offsetTop`. The cursor, the suggestions, the formula preview and the menus stay in the part that is left, and a reload shows the same text. Skipped in Firefox because Playwright's Firefox does not support `isMobile` |
| `accessible.mjs`     | owner                  | axe-core (WCAG 2.1 A and AA) at 1280 and 390 pixels in light and dark on sign-in, project list, editor (Code and Visual), Share, settings, bibliography form, history, template gallery and help pages, plus Tab walks on the project list, editor toolbar and Share dialog. It takes a picture of each page. Started by hand.                                                                                                                                                            |
| `guide-pictures.mjs` | owner                  | Saves step pictures for `/learn` in light theme at 1280 pixels wide, each clipped to its step and kept under 60 KB. Run it when updating the pictures in `services/web/public/img/help/`                                                                                                                                                                                                                                                                                                  |
| `handwriting.mjs`    | owner                  | Two drawn formulas and a photo are read, sent as files                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `landing.mjs`        | owner                  | Without a login: the landing page on a phone and a laptop, its pictures and source, and the way to the login page. Logged in, the same address goes to the projects                                                                                                                                                                                                                                                                                                                       |
| `logout.mjs`         | owner                  | Logging out in one window stops the editor that is open in another at once, and nothing typed after that is saved. The same person in another browser goes on                                                                                                                                                                                                                                                                                                                             |
| `hindi.mjs`          | owner                  | Hindi input, undo, the slash menu in Code and Visual, and saved text. A mixed comment stays on a Hindi word while another editor types before it. Jumps from `\ref` and `\cite` with Hindi around them. Uses LuaLaTeX to check SyncTeX from a Hindi line to the PDF and back. Chromium only                                                                                                                                                                                               |
| `pdf-to-word.mjs`    | owner, second          | An article, a letter in English and Hindi and a scan become Word files. A PDF with a password is refused, and the message says why                                                                                                                                                                                                                                                                                                                                                        |

`lib.mjs` and `write-requests.mjs` hold what they share. They are not checks.

`everyday.mjs` runs in Chromium with the owner and invited accounts.
It checks figures, tables, citations, chat, comments, suggestions, project
tags and actions, writing tools, compile logs and two tabs of the same project.
Enable chat, track changes, the reference picker and the symbol palette.
Use the built-in PDF viewer. Enable autocomplete, equation preview and
English spell check in the editor settings.

Every pull request runs the checks below against the image it builds and keeps their pictures for a week. Firefox logs and pictures go in `firefox/`, and WebKit ones go in `webkit/`. Scripts in one group use separate accounts. Pull requests make a fourth ordinary account so `hindi.mjs` can run alongside `together.mjs`.

| Group | Runs side by side                                           | Engine                     |
| ----- | ----------------------------------------------------------- | -------------------------- |
| 1     | `history.mjs`, `desktop.mjs`, `desktop.mjs`                 | Chromium, Chromium, WebKit |
| 2     | `history.mjs`, `desktop.mjs`, `phone.mjs`                   | Firefox, Firefox, WebKit   |
| 3     | `reject.mjs`, `phone.mjs`                                   | Chromium                   |
| 4     | `reject.mjs`, `keyboard.mjs`                                | Firefox, Chromium          |
| 5     | `connection.mjs` (restarts editor services while typing)    | Chromium                   |
| 6     | `connection.mjs` (without service restarts), `keyboard.mjs` | Firefox, WebKit            |
| 7     | `share.mjs` (all three accounts), `landing.mjs`             | Chromium                   |
| 8     | `share.mjs` (uses all three accounts)                       | Firefox                    |
| 9     | `view-link.mjs` (all three accounts), `handwriting.mjs`     | Chromium                   |
| 10    | `import-share.mjs` (all three accounts), `logout.mjs`       | Chromium                   |
| 11    | `together.mjs`, `hindi.mjs` (fourth account)                | Chromium                   |
| 12    | `everyday.mjs`                                              | Chromium                   |

`hindi.mjs` stays on Chromium because it uses CDP for the input method. `phone.mjs` and `keyboard.mjs` skip Firefox because Playwright's Firefox does not support `isMobile`. `connection.mjs` runs in Firefox without `CHECK_DISTURB` because the Chromium run already restarts the editor services. `keyboard.mjs` calls `page.touchscreen.tap` to focus the editor; that can differ between WebKit on Linux and Safari on a real iPhone, so a real phone is still needed for touch focus and native keyboard animation.

The pull request step runs these twelve groups in order. If a real runner goes past twelve minutes, drop `connection.mjs` in Firefox first (or move `history.mjs` in Firefox out of pull requests) and keep `desktop.mjs` in all three engines.

The Hindi SyncTeX check needs LuaLaTeX, Babel's Hindi locale and Noto Sans Devanagari on the test copy's compile server.

## Before the first run

**The test copy** needs its pages in English. The Word, PDF and handwriting checks need their matching features turned on. [`deploy/server/README.md`](../../../../deploy/server/README.md) says how.

**Three test accounts** with the same password. They must be ordinary accounts, not administrators. An administrator can open every project without an invitation, so `share.mjs`, `reject.mjs` and `view-link.mjs` report a FAIL for one.

For `import-share.mjs`, set `OVERLEAF_RESTRICT_INVITES_TO_EXISTING_ACCOUNTS=true` on the test server before it starts. Give the owner room for three editors on a new project so the missing account reaches the account check. The script makes its ZIP and the address with no account. If `view-link.mjs` runs on the same server, create an account for `later@checks.test` too.

**Playwright** with Chromium, Firefox, and WebKit for the iPhone and desktop runs, in a folder of its own. Version 1.52 was used so far. Python 3 is needed too.

```
mkdir ~/playwright && cd ~/playwright
npm install playwright@1.52
npx playwright install --with-deps --only-shell chromium
npx playwright install --with-deps firefox
npx playwright install --with-deps webkit
export NODE_PATH=~/playwright/node_modules
```

**The files to import**, in one folder. Run this in the root of the repository:

```
python3 services/clsi/word-import/test/samples.py ~/check-files
cp doc/testing/fixtures/pdf-to-word/*.pdf ~/check-files
```

## Running

Run the scripts in this folder. The accounts and the password come from the environment only. Do not write the password into a file.

```
export CHECK_OWNER=owner@example.org
export CHECK_SECOND=second@example.org
export CHECK_INVITED=invited@example.org
read -rs CHECK_PASSWORD && export CHECK_PASSWORD

node share.mjs http://localhost:PORT ~/check-results
node import-share.mjs http://localhost:PORT ~/check-results
node word.mjs http://localhost:PORT ~/check-results ~/check-files
CHECK_BROWSER=chromium node everyday.mjs http://localhost:PORT ~/check-results
```

The address, the folder for the results and the folder with the files can also be set as `CHECK_BASE`, `CHECK_OUT` and `CHECK_FIXTURES`. Set `CHECK_BROWSER` to `chromium` (the default), `firefox` or `webkit`. `phone.mjs` and `keyboard.mjs` run in Chromium and WebKit, `hindi.mjs` runs in Chromium only, and `desktop.mjs` runs in all three.

```
CHECK_BROWSER=firefox node desktop.mjs http://localhost:PORT ~/check-results/firefox
CHECK_BROWSER=firefox node history.mjs http://localhost:PORT ~/check-results/firefox
CHECK_BROWSER=firefox node reject.mjs http://localhost:PORT ~/check-results/firefox
CHECK_BROWSER=firefox node share.mjs http://localhost:PORT ~/check-results/firefox
CHECK_BROWSER=firefox node connection.mjs http://localhost:PORT ~/check-results/firefox
CHECK_BROWSER=webkit node desktop.mjs http://localhost:PORT ~/check-results/webkit
CHECK_BROWSER=webkit node phone.mjs http://localhost:PORT ~/check-results/webkit
CHECK_BROWSER=webkit node keyboard.mjs http://localhost:PORT ~/check-results/webkit
```

Then all of them in Chromium, one after the other:

```
for name in desktop word share import-share together reject view-link history phone keyboard handwriting hindi pdf-to-word landing logout; do node $name.mjs; done
```

- Each script takes between half a minute and a minute and a half.
- A script ends with 0 if everything passed, with 1 if something failed, and with 2 if a setting or a file is missing.
- Pictures of the screen and the downloaded files are in the folder for the results. The picture of a step that broke begins with `fail-`.
- Run the scripts one after the other. `word.mjs` counts the projects of the owner, so another script or person must not add one at the same time. The app also refuses a sign-in while the same account signs in somewhere else at that moment: two scripts that start together fail at the start.
- Do not run the whole set more than three times in an hour with the same accounts. After that the app refuses more Word files for a while.
- A script that is stopped by hand leaves its projects behind. They are called "Browser check: …", or have the name of a Word file.

## The invited person

`share.mjs`, `reject.mjs` and `view-link.mjs` need somebody who was invited by address with edit rights. The scripts do this through the app: the owner sends the invitation, and the other account finds it on its project list and accepts it. No e-mail has to arrive. If the test copy does send e-mail, that address gets one message for each run.

## Results of 25 December 2026

Build `da59481a0e`, Playwright 1.52, a throwaway copy of the portal with 2 processors, and ordinary test accounts for all three people.

| Check                    | Result   | Notes                                                                                            |
| ------------------------ | -------- | ------------------------------------------------------------------------------------------------ |
| Word                     | 15 of 15 | 6 documents, 3 exports, 2 exported to Word again                                                 |
| Share                    | 11 of 11 | The invited person had no access before the invitation, and could still write after the new link |
| Reject                   | 9 of 9   | The clicks were 0, 0, 60, 150, 300 and 500 ms apart                                              |
| View link                | 33 of 33 | 49 requests and 6 live changes refused, for each of the two links                                |
| History                  | 11 of 11 | Files compared byte for byte                                                                     |
| Phone, 360 to 768 pixels | 41 of 41 |                                                                                                  |
| Handwriting              | 5 of 5   | 2 formulas. One had a capital X for a large x                                                    |
| Hindi typing             | 15 of 15 | In Code and in Visual                                                                            |
| PDF to Word              | 4 of 4   | 3 files in 6 to 11 seconds, 1 with a password refused                                            |

In the first run of that night, on build `b2381c429f`, the invited person was an administrator, so "the invited person can still write" said nothing. The run above has shown it with an ordinary account, for `share.mjs` and `reject.mjs`.
