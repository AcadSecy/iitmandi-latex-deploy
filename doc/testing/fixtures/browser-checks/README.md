# Browser checks

Small scripts that do in a browser what people do in the portal, and say PASS or FAIL for each thing they look at. Each one signs in with test accounts, makes the projects it needs and removes them at the end.

**Run them against a test copy only, never against the live site.** They make and delete projects, invite people and start many conversions and compiles.

**The scripts in this folder have not been run against a portal yet.** The results below come from their first, rough versions. The scripts were tidied after that, and only tried against a small stand-in for the app. The first run on a test copy may show faults in the scripts themselves.

## What each one checks

| Script | Accounts | What it checks |
| --- | --- | --- |
| `word.mjs` | owner | Six Word files become projects with a PDF. The review can be cancelled and leaves nothing. Two pictures of one name stay two. A project is exported to Word, HTML and Markdown |
| `share.mjs` | owner, second, invited | "Get a new link" ends the old view link and the open session of whoever used it. The invited person keeps the project and can still write |
| `reject.mjs` | owner, invited | Two people reject the same suggested deletion, 0 to 500 ms apart. The word comes back once |
| `phone.mjs` | owner | The editor, its menus, the project list and an import error at 360, 390, 412, 500 and 768 pixels. Nothing is cut off at the sides |
| `handwriting.mjs` | owner | Two drawn formulas are read and put into the text |
| `hindi.mjs` | owner | Hindi through an input method, in Code and in Visual: typing, undo, typing after a slash, and what is there after a reload. The slash menu opens in Code. It stays closed in Visual, which is intended |
| `pdf-to-word.mjs` | owner, second | An article, a letter in English and Hindi and a scan become Word files. A PDF with a password is refused, and the message says why |

`lib.mjs` holds what they share. It is not a check.

## Before the first run

**The test copy** needs Word import, the document exports, PDF to Word and Handwriting to LaTeX turned on, and its pages in English. [`deploy/server/README.md`](../../../../deploy/server/README.md) says how.

**Three test accounts** with the same password. They must be ordinary accounts, not administrators. An administrator can open every project without an invitation, so `share.mjs` and `reject.mjs` report a FAIL for one.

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
for name in word share reject phone handwriting hindi pdf-to-word; do node $name.mjs; done
```

- Each script should take about a minute or less. This is an estimate.
- A script ends with 0 if everything passed, with 1 if something failed, and with 2 if a setting or a file is missing.
- Pictures of the screen and the downloaded files are in the folder for the results. The picture of a step that broke begins with `fail-`.
- Run the scripts one after the other. `word.mjs` counts the projects of the owner, so another script or person must not add one at the same time.
- Do not run the whole set more than three times in an hour with the same accounts. After that the app refuses more Word files for a while.
- A script that is stopped by hand leaves its projects behind. They are called "Browser check: …", or have the name of a Word file.

## The invited person

`share.mjs` and `reject.mjs` need somebody who was invited by address with edit rights. The scripts do this through the app: the owner sends the invitation, and the other account finds it on its project list and accepts it. No e-mail has to arrive. If the test copy does send e-mail, that address gets one message for each run.

## Results of 25 December 2026

Made with the rough versions, Playwright 1.52 and a copy of the portal.

| Check | Build | Result |
| --- | --- | --- |
| Word | `b2381c429f` | 6 documents and 3 exports passed |
| Share | `b2381c429f` | 9 of 9 |
| Reject | `b2381c429f` | 7 of 7. The clicks were 0, 0, 60, 150, 300 and 500 ms apart |
| Phone, 360 to 412 pixels | `da59481a0e` | 24 of 24 |
| Small tablet, 500 and 768 pixels | `da59481a0e` | 16 of 16 |
| Handwriting | `da59481a0e` | 2 formulas read and put into the text. One had a capital X for a large x |
| Hindi typing | `da59481a0e` | Passed in Code and in Visual |
| PDF to Word | `da59481a0e` | 3 files converted, 1 with a password refused |

The invited person was an administrator in that run and was added to the project from outside the app. So "the invited person can still write" was not really tested. It needs a run with an ordinary account.

The tidied scripts print more lines than these numbers, because they check more:

- `share.mjs` and `reject.mjs`: the invited person had no access before the invitation and has edit rights after it.
- `share.mjs`: the viewer must see the message about being removed, or be back at the project list. Before, some words on the page were enough.
- `word.mjs`: the review counts two pictures, the exported Word file really is one, and two imported documents can be exported to Word again.
- `hindi.mjs`: each round has its own project, the slash menu is judged and not only counted, and the text is compared after a reload.
- `pdf-to-word.mjs`: the download really is a Word file, and the refusal names the password. Each account converts one file at a time, because the app does not take two at once from one person.
- All: the test projects are removed.
