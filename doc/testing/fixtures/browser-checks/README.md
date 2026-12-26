# Browser checks

Small scripts that do in a browser what people do in the portal, and say PASS or FAIL for each thing they look at. Each one signs in with test accounts, makes the projects it needs and removes them at the end.

**Run them against a test copy only, never against the live site.** They make and delete projects, invite people and start many conversions and compiles.

## What each one checks

| Script            | Accounts               | What it checks                                                                                                                                                                                                                                                                                                           |
| ----------------- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `word.mjs`        | owner                  | Six Word files become projects with a PDF. The review can be cancelled and leaves nothing. Two pictures of one name stay two. A project is exported to Word, HTML and Markdown                                                                                                                                           |
| `share.mjs`       | owner, second, invited | "Get a new link" ends the old view link and the open session of whoever used it. The invited person keeps the project and can still write                                                                                                                                                                                |
| `reject.mjs`      | owner, invited         | Two people reject the same suggested deletion, 0 to 500 ms apart. The word comes back once                                                                                                                                                                                                                               |
| `connection.mjs`  | owner, invited         | Two people type in one file while one loses the connection four times, for 1 to 8 seconds. Every word is there once for both, also after a reload. `CHECK_DISTURB` holds commands, one on each line, that it runs while both are typing, such as a restart of Redis                                                      |
| `view-link.mjs`   | owner, second, invited | Somebody who came in with a view link, or with an edit link from earlier, tries 49 requests that change the project or show who is in it, and six changes over the live connection. All are refused and the project stays the same. Also: logged out, sharing off and on, copying, and invited people who open the links |
| `history.mjs`     | owner                  | Label a version, take back one file with Hindi text, a deleted file, an old picture and the whole project, and undo it. The files are compared byte for byte                                                                                                                                                             |
| `phone.mjs`       | owner                  | The editor, its menus, the project list and an import error at 360, 390, 412, 500 and 768 pixels. Nothing is cut off at the sides                                                                                                                                                                                        |
| `keyboard.mjs`    | owner                  | Typing at 360 and 412 pixels while the keyboard takes the lower part of the screen, as in Chrome on Android. The cursor, the suggestions, the formula preview and the menus stay in the part that is left, and a reload shows the same text                                                                              |
| `handwriting.mjs` | owner                  | Two drawn formulas are read and put into the text                                                                                                                                                                                                                                                                        |
| `hindi.mjs`       | owner                  | Hindi through an input method, in Code and in Visual: typing, undo, typing after a slash, and what is there after a reload. The slash menu opens in Code. It stays closed in Visual, which is intended                                                                                                                   |
| `pdf-to-word.mjs` | owner, second          | An article, a letter in English and Hindi and a scan become Word files. A PDF with a password is refused, and the message says why                                                                                                                                                                                       |

`lib.mjs` and `write-requests.mjs` hold what they share. They are not checks.

Every pull request runs `connection.mjs`, `history.mjs`, `share.mjs`, `reject.mjs`, `view-link.mjs`, `phone.mjs`, `keyboard.mjs` and `hindi.mjs` against the image it builds, and keeps their pictures for a week.

## Before the first run

**The test copy** needs Word import, the document exports, PDF to Word and Handwriting to LaTeX turned on, and its pages in English. [`deploy/server/README.md`](../../../../deploy/server/README.md) says how.

**Three test accounts** with the same password. They must be ordinary accounts, not administrators. An administrator can open every project without an invitation, so `share.mjs`, `reject.mjs` and `view-link.mjs` report a FAIL for one.

**Playwright** with Chromium, in a folder of its own. Version 1.52 was used so far. Python 3 is needed too.

```
mkdir ~/playwright && cd ~/playwright
npm install playwright@1.52
npx playwright install chromium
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
node word.mjs http://localhost:PORT ~/check-results ~/check-files
```

The address, the folder for the results and the folder with the files can also be set as `CHECK_BASE`, `CHECK_OUT` and `CHECK_FIXTURES`. Then all of them, one after the other:

```
for name in word share reject view-link history phone handwriting hindi pdf-to-word; do node $name.mjs; done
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
