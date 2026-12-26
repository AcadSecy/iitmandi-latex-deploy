# First-time student session: making a report (#139)

A short script for running a session with a student who has never used IIT Mandi LaTeX. Run it with two students (P1 and P2), covering both a laptop and a phone. Allow 30 to 40 minutes for each student.

## Aim

Find out whether a first-time student can sign in, pick a report template, edit it, build a PDF, add a picture, fix a simple error, download the PDF, and edit a line on a phone without help. We are testing the site, not the student.

## What to prepare

- The site address `https://latex.iitmandi.ac.in`.
- One IIT Mandi Google account for the student (never share passwords or borrow someone else's account). If the test server uses password accounts instead, prepare a test account for that session only.
- A laptop with a current browser (Chrome, Firefox, Safari or Edge released in the last year).
- A phone (Android or iPhone) on campus Wi-Fi or mobile data.
- One small PNG or JPEG picture (under 5 MB) on the laptop, with no personal faces or private text.
- A second IIT Mandi email address (a facilitator test account) if checking **Share**.
- A timer and a blank copy of the table under **What to write down**.
- Write down the build version shown on **Report a problem** (`/report-problem`) before you start.

Rules for the facilitator:

- Do not point at buttons or take the mouse while the student is thinking.
- Wait two minutes before giving a hint. Write down every hint you give.
- Do not record the student's real name, roll number, email address, password, or project link in public notes.

## Steps with exact words to say

Read each quoted line aloud. Keep your own comments neutral.

### Opening

Say: "Thank you for helping test IIT Mandi LaTeX. We are testing the site, not you. Please say aloud what you are looking for and what you expect each button to do. There are no grades and no wrong clicks. Tell me whenever something feels confusing. Please do not type real personal details into the report. May I start?"

### Step 1: Sign in and start a report (laptop)

Say: "Please open the site and sign in with your IIT Mandi Google account. Then start a report for a lab experiment or a project."

Watch for:

- **Create a new project** (first visit) or **New project**, then **More templates** and **All templates**, or **Browse templates** (first visit) to open `/templates`.
- **Search** or **Next** in the template gallery.
- Choosing **IIT Mandi Lab Report** or **IIT Mandi Project Report**, then clicking **Open as Template**.
- Whether they notice that the templates are drafts and not yet an official circular.

### Step 2: Replace sample text and build the PDF

Say: "Please replace the sample name and title with made-up details, then make the PDF."

Watch for:

- Whether they use **Code** or **Visual** above the editor.
- Replacing the sample name (`Your Name` in **IIT Mandi Lab Report**, or `First Student` in **IIT Mandi Project Report**) and the title without breaking LaTeX commands.
- Clicking **Recompile** and checking that the PDF updates on the right.

### Step 3: Add a picture and jump from PDF to text

Say: "Please add this picture to the project, show it in your report, and make the PDF again. Then double-click something in the PDF to find it in your text."

Watch for:

- Clicking **Upload** above the file list and choosing the picture.
- Adding a new `\includegraphics` (or using the **Insert** menu **Figure** options) without replacing `iitmandi-logo`.
- Clicking **Recompile** and seeing the picture in the PDF.
- Double-clicking in the PDF to jump to the matching line in the editor.

### Step 4: Fix a planted error

Say: "Please delete one closing curly brace `}` from a heading line, click Recompile, and tell me what went wrong using the screen. Then fix it and make the PDF again."

Watch for:

- Opening **Logs and output files** next to the PDF and reading the first error and its line number.
- Noticing the banner over the old PDF: `The latest compile failed. This is the PDF from your last successful compile.`
- Restoring `}` (by typing or Undo with Ctrl+Z) and clicking **Recompile**.

### Step 5: Download the PDF and check sharing

Say: "Please save the PDF to this computer. Then open the sharing window and show me how you would let a partner read your report without changing it."

Watch for:

- **File › Download › Download as PDF** or **Download PDF** in the PDF toolbar.
- Clicking **Share** and choosing **Viewer** or a view-only link (share links are view-only when edit links are off, and still require IIT Mandi sign-in).
- Optional: checking **History** to see earlier versions.

### Step 6: Edit one line on a phone

Say: "Please open the same project on the phone. Go to your text, add one sentence, make the PDF, and check that the new sentence appears."

Watch for:

- Using the mobile tabs **Files**, **Code**, and **PDF**.
- Finding **Recompile** on the **Code** tab (and **View logs** if an error appears).
- Whether any button is cut off, hidden behind the keyboard, or hard to tap.

### Step 7: Find help and close

Say: "If you got stuck later on your own, where would you look for help or tell someone about a broken page?"

Watch for:

- **Help › Help guide** (`/learn`), **Help › Contact us**, or **Report a problem** in the footer.

Closing words: "That is all. Thank you for your time. What felt easiest today, and what was the most confusing part? You can delete this practice project now, or I will remove the test copy after the session."

## What to write down

Fill in one copy per student. Keep real names and email addresses out of the repository.

- Participant code: `P1` or `P2`
- Date (IST):
- Build version (from `/report-problem`):
- Laptop OS and browser:
- Phone OS and browser:
- Network (campus Wi-Fi / mobile data):

| Step | Result (without help / with hint / failed) | Time (s) | Wrong clicks or confusing words | Exact message or error seen |
| --- | --- | --- | --- | --- |
| 1. Sign in and pick template | | | | |
| 2. Edit text and recompile | | | | |
| 3. Upload picture and PDF jump | | | | |
| 4. Read error and fix it | | | | |
| 5. Download PDF and check Share | | | | |
| 6. Edit and recompile on phone | | | | |
| 7. Find help or report a problem | | | | |

Also note:

- Top three moments where the student hesitated.
- Any layout problem on the phone.
- Short quotes from the student (with no personal details).
- Confirm that the test project and uploaded picture were deleted after the session.

## When it counts as passed

The session passes when all of the following are true:

- Both P1 and P2 finish the script, covering laptop and phone.
- Each student signs in, opens **IIT Mandi Lab Report** or **IIT Mandi Project Report** with **Open as Template**, edits text, clicks **Recompile**, adds a picture, reads and fixes the planted error via **Logs and output files**, and saves the PDF with **Download as PDF** or **Download PDF**.
- On the phone, each student switches between **Files**, **Code**, and **PDF**, adds one sentence, clicks **Recompile**, and sees the updated PDF with all needed buttons reachable.
- Each student finds **Help › Help guide**, **Help › Contact us**, or **Report a problem**.
- No step causes a server error, a sign-in loop, or lost text.
- Every step that needed a hint or failed is recorded with its cause, and real defects are filed as GitHub issues without personal details or project links.
