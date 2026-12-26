# Office staff session: page setup and logo (#12)

A script for watching two office staff members (Staff 1 and Staff 2) prepare a notice, set its page layout, add the Institute logo, review it together, and download it without writing LaTeX. Allow about 45 minutes.

## Aim

Check that non-technical staff can use **Visual** mode, **Insert › IIT Mandi logo**, **Format › Page setup…**, **Share**, **Review**, and **Download** on a real notice, with clear wording and no need to edit code.

## What to prepare

- Two laptops with current browsers (Chrome, Firefox, Safari or Edge released in the last year).
- Two IIT Mandi Google accounts (one for Staff 1, one for Staff 2). Never share passwords.
- `https://latex.iitmandi.ac.in` ready on both laptops. Write down the build version from **Report a problem** (`/report-problem`).
- A plain text note containing three short made-up lines for a practice notice (a heading, one short body paragraph, and a sender title). Do not use real names, student records, or an official circular.
- Check before starting whether **Export as Word document (.docx)** is turned on in the build under test (it depends on `ENABLE_PANDOC_CONVERSIONS`).
- Microsoft Word (or LibreOffice Writer) on one laptop, if available, to check the exported `.docx` file.
- A timer and a blank copy of the table under **What to write down**.

Rules for the facilitator:

- Do not read out LaTeX commands.
- Wait two minutes before giving a hint, and note every hint.
- Keep real names, email addresses, and project links out of public notes.

## Steps with exact words to say

Read each quoted line aloud.

### Opening

Say: "Thank you for trying IIT Mandi LaTeX. We want to see whether the menus and dialogs make sense for everyday office documents. We are testing the tool, not you. You do not need to write any code. Please speak aloud as you look around, and tell me whenever a word or button is unclear. May I start?"

### Step 1: Create a blank document (Staff 1)

Say: "Please sign in with your IIT Mandi Google account and start a blank project named Office Notice Practice. If you prefer not to see code, switch to the visual view."

Watch for:

- **Create a new project** (first visit) or **New project**, then **Blank project**, typing the **Project name**, and clicking **Create**.
- Switching from **Code** to **Visual** above the editor.
- Optional note if they explore templates: **IIT Mandi Formal Letter** is a personal letter template, not the Institute's official letterhead.

### Step 2: Re-insert the IIT Mandi logo (Staff 1)

A new blank project already shows the logo at the top of the page.

Say: "Imagine you removed the logo by mistake, or started a document without one. Please delete the logo from the top, check that it is gone in the PDF, then put the IIT Mandi logo back and make the PDF again."

Watch for:

- Deleting the logo and clicking **Recompile**.
- Using **Insert › IIT Mandi logo** or the toolbar button **Insert the IIT Mandi logo**.
- Checking that `iitmandi-logo.jpg` is in the file list (re-added if deleted) and that the PDF shows the logo cleanly after **Recompile**.

### Step 3: Paste text and change Page setup (Staff 1)

Say: "Please paste the three practice lines below the heading. Now change the page layout without typing any code: set A4 paper, 12 pt font size, 1.5 line spacing, 2.5 cm margins on all sides, and Times font."

Watch for:

- Opening **Format › Page setup…** or the **Page setup** button (line-spacing icon) at the start of the toolbar.
- Selecting **Paper size** (`A4`), **Font size** (`12 pt`), **Line spacing** (`1.5 lines`), **Margins (all sides)** (`2.5 cm`), and **Font** (`Times`).
- Clicking **Apply and recompile**, and checking whether the PDF updates without needing a second click on **Recompile**.
- Whether the pasted text stays unchanged.

Follow-up: Say: "Now change the margins to 3 cm and apply it. Then undo that change and check that the old margins come back."

Watch for:

- Seeing the hint inside the dialog: `Changed your mind afterwards? Undo (Ctrl+Z) puts the old settings back.`
- Pressing Ctrl+Z (or **Edit › Undo**), clicking **Recompile** if needed, and confirming the 2.5 cm margin returns.

### Step 4: Check the safety messages (optional, Staff 1)

Only if time allows:

- Open a second `.tex` file that is not the main file (for example a chapter file in **IIT Mandi Thesis**) and click **Format › Page setup…**. Say: "Please try to change the page margins from here." Watch whether they find **Open the main file**.
- Open **IIT Mandi Presentation** and click **Format › Page setup…**. Confirm it shows: `This template controls its own page layout; Page setup is unavailable here.`
- Note for the facilitator: on a document that sets its own fonts (for example with `polyglossia` or `fontspec`), **Font** is disabled and shows: `This document chooses its own fonts, so they can only be changed in the code.`

### Step 5: Share and review together (Staff 1 and Staff 2)

Say to Staff 1: "Please share this document with your colleague so they can comment and suggest changes without changing your text directly."

Watch for:

- Clicking **Share**, entering Staff 2's IIT Mandi email address, and choosing the **Reviewer** role (note: if **Reviewing** is not available on that project, invite as **Editor** and write that down).

Say to Staff 2: "Please open the shared project, leave a comment on the second sentence, and suggest replacing one word."

Watch for:

- Selecting text, clicking **Add comment**, and posting in the **Review** panel.
- Clicking the pencil button next to **Code** and **Visual**, switching to **Reviewing**, and making one word change.

Say to Staff 1: "Please accept the suggested word change and mark the comment resolved. Then open the version history and show me how you would go back to an earlier copy."

Watch for:

- Accepting the suggestion and resolving the comment in the **Review** panel (finding **Resolved comments**).
- Opening **History** and finding **Restore this version** or the menu (⋮) item **Restore project to this version**.

### Step 6: Download PDF and Word copy (Staff 1)

Say: "Please save a PDF copy for printing, and save a Word copy so someone outside this tool can read it."

Watch for:

- **File › Download › Download as PDF** (or **Download PDF** in the PDF toolbar).
- **File › Download › Export as Word document (.docx)**.
- Remind Staff 1 that changes made inside the Word file do not come back to IIT Mandi LaTeX.
- If Microsoft Word is available, open the `.docx` file and note any moved margins, missing logo, or changed font.

### Closing

Say: "Thank you both. Which step felt easiest? Which button or label was hard to understand? Would you feel comfortable preparing a simple notice here? Please leave the test project open only if you want us to save a screenshot, otherwise we can delete it now."

## What to write down

- Participant codes: `Staff 1`, `Staff 2` (no real names or emails)
- Date (IST):
- Build version (from `/report-problem`):
- OS and browser on each laptop:
- Was **Export as Word document (.docx)** enabled? (yes / no)
- Was **Reviewing** / **Reviewer** available? (yes / no)

| Step | Staff | Result (without help / with hint / failed) | Time (s) | Confusing labels or steps | PDF or file result |
| --- | --- | --- | --- | --- | --- |
| 1. Create blank project and Visual mode | Staff 1 | | | | |
| 2. Remove and re-insert IIT Mandi logo | Staff 1 | | | | |
| 3. Paste text and apply all 5 Page setup fields | Staff 1 | | | | |
| 3b. Change margins to 3 cm, then Undo | Staff 1 | | | | |
| 4. Optional safety messages | Staff 1 | | | | |
| 5. Share, comment, suggest, accept, resolve, History | Both | | | | |
| 6. Download PDF and Word copy | Staff 1 | | | | |

Also record:

- Any text lost, moved, or garbled after **Page setup** or **Visual** edits.
- Logo size, position, and clarity in the PDF and in the exported `.docx`.
- Exact words the staff found confusing.
- Confirm the practice project was deleted after the session.

## When it counts as passed

The session passes when all of the following are true:

- Staff 1 completes steps 1 to 3 and step 6 without writing LaTeX commands by hand.
- **Insert › IIT Mandi logo** (or the toolbar button) restores the logo, and the PDF displays it clearly.
- **Format › Page setup…** applies all five settings (**Font size**, **Line spacing**, **Margins (all sides)**, **Paper size**, **Font**) with **Apply and recompile**, keeps all pasted text intact, and **Undo** (Ctrl+Z) restores the previous margin.
- Staff 2 adds a comment and a suggestion (or edit if **Reviewing** is unavailable), Staff 1 accepts it and resolves the comment, and both find **History**.
- Both **Download as PDF** (or **Download PDF**) and **Export as Word document (.docx)** download cleanly and open without errors (if Word export is enabled).
- No step triggers a server error, broken dialog, or lost edit, and every confusing label or defect is filed as a GitHub issue without personal data or project links.
