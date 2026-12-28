# Hindi typing sheet: real keyboard and phone (#182)

A short test sheet for trying Hindi (Devanagari) typing in IIT Mandi LaTeX with a real physical keyboard and a real phone. Allow 30 to 40 minutes.

## Aim

Check that typing, editing, deleting, copying, and compiling Hindi text works properly on a real desktop Hindi keyboard (or OS input method) and on a real phone keyboard, and record any cursor jumps, broken vowel signs, dropped letters, or font problems.

## What to prepare

- `https://latex.iitmandi.ac.in` and one IIT Mandi Google account for the tester.
- One laptop with a real Hindi keyboard or OS Hindi input method (for example InScript or Phonetic). Write down which OS, browser, and input method you use.
- One real phone (Android or iPhone) with a Hindi keyboard enabled (for example Gboard Hindi or the iOS Hindi keyboard). Write down the phone model, OS, browser, and keyboard app.
- One blank practice project created with **New project › Blank project** (or **Create a new project › Blank project**).
- Write down the build version shown on **Report a problem** (`/report-problem`).
- Keep the exact LaTeX setup from `/learn#hindi` ready to paste after `\documentclass`:

```latex
\usepackage{polyglossia}
\setotherlanguage{hindi}
\newfontfamily\devanagarifont[Script=Devanagari]{Mangal}
```

Facts to remember from `/learn#hindi`:

- Wrap Hindi text in `\texthindi{...}`.
- Click **Recompile**. The compile switches to XeLaTeX by itself when `polyglossia` is loaded.
- `Mangal` and `Nirmala UI` map to Noto Sans Devanagari. `Kokila` maps to Noto Serif Devanagari. You can also write `Noto Sans Devanagari` or `Noto Serif Devanagari` directly.
- `Aparajita` is not installed. The PDF builds without Hindi text, and **Logs and output files** reports the missing font.
- For **IIT Mandi Presentation**, also add `\newfontfamily\devanagarifontsf[Script=Devanagari]{Mangal}`.
- Known XeLaTeX limit: copying or searching Hindi text from the PDF can lose the short vowel sign `ि`, which sits before its consonant. The printed text is correct. Do not mark that known limit as a new bug, but still record what you see.

Test words to type (cover short `ि`, conjuncts, chandrabindu, anusvara, nukta, and danda):

- Short `ि`: `किताब परिचय विज्ञान`
- Conjuncts: `प्रमुख अक्षर विश्वविद्यालय राष्ट्रीय`
- Anusvara and chandrabindu: `मंडी हाँ चाँद`
- Nukta and punctuation: `पढ़ाई सड़क फ़ाइल यह एक परीक्षण है।`
- Mixed line: `IIT Mandi \texthindi{में परिचय}` (English outside, Hindi inside `\texthindi{...}`)

## Steps with exact words to say

Read each quoted line aloud. Complete steps 1 to 6 on the laptop first, then do step 7 on the phone (repeating steps 1 to 4). Do step 8 on both.

### Opening

Say: "Thank you for testing Hindi typing on IIT Mandi LaTeX. We are checking how the editor and PDF handle real Hindi keyboards on a laptop and a phone. Please tell me right away if a letter doubles, disappears, moves to the wrong place, or looks broken. May I start?"

### Step 1: Set up Hindi in a blank project (laptop)

Say: "Please open the blank project, stay in **Code** view, and paste these three lines right after `\documentclass`. Then click **Recompile**."

Watch for:

- Whether the project compiles without errors after switching to XeLaTeX by itself.
- Check **Settings › Compiler** if needed to confirm XeLaTeX was selected.

### Step 2: Type Hindi words directly in Code mode

Say: "Please switch to your Hindi keyboard. In `main.tex`, type the first four test lines inside `\texthindi{}`, and type the fifth line with `IIT Mandi` outside `\texthindi{}` and `में परिचय` inside it. Type slowly, one line at a time, and watch the cursor and the vowel signs."

Watch for:

- Doubled letters, dropped letters, or split vowel signs while composing a word.
- Conjuncts (`प्र`, `क्ष`, `त्र`, `श्र`) forming properly in the editor.
- Backspace deleting the expected character or mark.
- Moving the cursor left and right across `किताब` and `राष्ट्रीय`.
- Selecting a Hindi word, copying it, pasting it on a new line, and pressing Undo (Ctrl+Z).

### Step 3: Compile and inspect the PDF

Say: "Please click **Recompile** and check every word in the PDF on the right against what you typed."

Watch for:

- Every conjunct, `ि` matra, chandrabindu, nukta, and `।` rendering properly in the PDF.
- **Logs and output files** showing no **Missing character** warning.
- Mixed English and Hindi line rendering properly (`IIT Mandi` outside `\texthindi{...}`). Also note what happens if an English word is placed inside `\texthindi{...}`.

### Step 4: Try Visual mode and Page setup

Say: "Please switch from **Code** to **Visual** above the editor, edit one existing Hindi word, and switch back to **Code**. Then open **Format › Page setup…** and change **Line spacing** to **1.5 lines**."

Watch for:

- Hindi words displaying cleanly in **Visual** mode and staying intact after switching back to **Code**.
- In **Format › Page setup…**, **Font** is locked with: `This document chooses its own fonts, so they can only be changed in the code.`
- Changing **Line spacing** and clicking **Apply and recompile** keeps the `polyglossia` lines intact and preserves Hindi in the PDF.

### Step 5: Check PDF download and copy-paste (laptop)

Say: "Please download the PDF using **Download PDF** (or **File › Download › Download as PDF**). Open it on your computer, copy the line with `किताब` and `परिचय`, and paste it into a plain text box. Tell me what changed."

Watch for:

- Whether the PDF prints cleanly in the system PDF viewer.
- Whether `ि` is lost when copying or searching (known XeLaTeX limit; record separately from editor bugs).
- Optional: test **File › Download › Export as Word document (.docx)** and check if all Devanagari letters survive.
- Optional: add a short Hindi comment with **Add comment** and check that it saves cleanly.

### Step 6: Optional font and template checks (laptop)

Say (if testing these): "Please change `Mangal` to `Kokila` and recompile to check the serif font. Then test the same lines in **IIT Mandi Presentation** with `\devanagarifontsf`."

- Optional negative test: in the blank project, change `Mangal` to `Aparajita`, click **Recompile**, and confirm **Logs and output files** warns that the font cannot be found. Change it back to `Mangal` afterwards.

### Step 7: Repeat on a real phone

Say: "Please open the same project on the phone. Go to the **Code** tab, open your Hindi keyboard, and type `किताब`, `विश्वविद्यालय`, `चाँद`, and `यह एक परीक्षण है।` inside `\texthindi{}`. Try predictive suggestions or swipe typing if you use them. Then tap **Recompile** and check the **PDF** tab."

Watch for:

- Keyboard composition committing whole words cleanly without repeating syllables or erasing the closing `}`.
- Placing the cursor inside `\texthindi{}` by tapping.
- Switching between **Files**, **Code**, and **PDF** while the Hindi keyboard is open.
- Tapping **Recompile** and zooming the **PDF** tab to check matras and conjuncts.
- Backspace and undo working cleanly on the phone keyboard.

### Step 8: Type with the slash menu open (laptop and phone)

This is the check that #182 still needs. The slash menu is in **Code** only, and it opens only when `/` is the first character on its line, outside `\texthindi{}`. On some Hindi keyboards the `/` key types a Hindi letter, so type `/` with the English keyboard and then switch.

Say: "In **Code** view, go to a new empty line and type `/`. A menu opens. Leave it open, switch to your Hindi keyboard, and type `किताब`. Then press Enter once and type `परिचय`."

Watch for:

- The menu closing when the Hindi word starts, and staying closed.
- `/किताब` staying on the line exactly as typed, with no letter doubled or lost.
- Enter making a new line, and not putting in a table or another entry from the menu.
- The cursor staying in the text, so that `परिचय` goes in without another click or tap.

Then say: "On another new line, type `/` again. On the laptop, press Escape. On the phone, tap in the text outside the menu. Type `विज्ञान`, press Undo until the word is gone, and reload the page."

Watch for:

- The menu closing with `/` kept, and the word going into the text.
- Undo taking the Hindi word back and leaving the lines above as they were.
- The same text after the reload.

Delete these lines before the next **Recompile**: they stand outside `\texthindi{}`, so the PDF would not print them properly.

### Closing

Say: "Thank you. Which words gave you trouble, and did the editor behave differently from other apps where you type Hindi? We can delete the test project once we copy the notes."

## What to write down

Keep real names and email addresses out of the public repository.

- Tester code (for example `T1`):
- Date (IST):
- Build version (from `/report-problem`):
- Laptop OS, browser, and Hindi keyboard or input method:
- Phone model, OS, browser, and Hindi keyboard app:
- Font used (`Mangal`, `Nirmala UI`, `Kokila`, `Noto Sans Devanagari`, or `Noto Serif Devanagari`):

| Check | Device (laptop / phone) | Result (pass / issue / known limit) | Exact word tried | What happened |
| --- | --- | --- | --- | --- |
| Auto-switch to XeLaTeX | Laptop | | | |
| Short `ि` typing and cursor | | | `किताब परिचय विज्ञान` | |
| Conjuncts typing | | | `प्रमुख अक्षर विश्वविद्यालय राष्ट्रीय` | |
| Anusvara and chandrabindu | | | `मंडी हाँ चाँद` | |
| Nukta and danda | | | `पढ़ाई सड़क फ़ाइल यह एक परीक्षण है।` | |
| Backspace, copy-paste, Undo | | | | |
| Mixed English and Hindi | | | `IIT Mandi \texthindi{में परिचय}` | |
| PDF visual match and logs | | | | |
| Visual mode round trip | Laptop | | | |
| Page setup locks Font, keeps Hindi | Laptop | | | |
| Copy or search from downloaded PDF | Laptop | | `किताब परिचय` | |
| Optional: `.docx` export | Laptop | | | |
| Optional: Presentation `\devanagarifontsf` | Laptop | | | |
| Optional: `Aparajita` missing-font log | Laptop | | | |
| Phone suggestions or swipe typing | Phone | | | |
| Phone tab switch (`Files`, `Code`, `PDF`) | Phone | | | |
| Hindi typed while the slash menu is open | Laptop | | `/किताब` | |
| Hindi typed while the slash menu is open | Phone | | `/किताब` | |
| Slash menu closed, then typing, Undo and reload | Laptop | | `विज्ञान` | |
| Slash menu closed, then typing, Undo and reload | Phone | | `विज्ञान` | |

Also note:

- Screenshot file names if any bug is captured (with no personal data).
- Note whether the tester tested **Report a problem** in Hindi (remember long Hindi text can be cut off with `...` in the email link when mail sending is off).
- Confirm the practice project was deleted after the session.

## When it counts as passed

The check passes when all of the following are true:

- Both a real desktop Hindi keyboard (or OS input method) and a real phone Hindi keyboard are tested and recorded with their exact OS, browser, and keyboard app.
- The project switches to XeLaTeX automatically on **Recompile** with no **Missing character** warning.
- All five test lines type cleanly without doubled letters, dropped matras, broken conjuncts, or eaten closing braces `}` in **Code** mode on both laptop and phone.
- Backspace, arrow movement, copy-paste, and Undo work without corrupting Hindi text.
- With the slash menu open, on both laptop and phone, the menu closes when Hindi is typed, the text stays as typed, and nothing from the menu is put in.
- Every printed word matches what was typed in the PDF preview and in the downloaded PDF.
- **Format › Page setup…** disables **Font** and keeps the `polyglossia` lines intact when changing **Line spacing**.
- The known XeLaTeX PDF copy-and-search `ि` limit is noted clearly and not confused with an editor bug.
- Any new typing, cursor, **Visual** mode, or phone keyboard bug is filed as a GitHub issue with the exact input method, word, and expected versus actual output (no personal details).
