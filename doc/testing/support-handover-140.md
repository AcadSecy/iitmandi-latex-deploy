# Support handover: a failed compile and a login problem (#140)

One page for the person who answers reports about IIT Mandi LaTeX. Written on 25 December 2026 from the build `da59481a0e` and what is decided on GitHub. The two first replies are drafts for the owners to approve. The dry run with real messages has not been done yet.

## To fill in by the owners

| Gap | Value |
| --- | --- |
| Support address: a mailbox that somebody watches | **TO FILL** (#10, #99) |
| Who answers first, and who stands in | **TO FILL** |
| Contact at DCS. DCS was named as responder on 8 December, when people still signed in with the Institute's directory password. Since 23 December they use Google (#326), so this needs a new yes. | **TO FILL** |
| Who helps with the IIT Mandi Google account itself: password, second step, blocked account | **TO FILL** |
| Administrators of the portal, for "pass on" below | **TO FILL** |
| Time to the first reply. The proposal in [incident-tabletop-138.md](incident-tabletop-138.md) is 15 minutes, 09:00 to 23:00 IST. It is not agreed. | **TO FILL** |

## How a report arrives

- **Report a problem** is at the bottom of the login page and other pages, on the help page and on error pages. In the editor it is **Contact us** in the Help menu. It works without logging in.
- **Now:** the page opens the person's own email program with the text filled in. The subject is "IIT Mandi LaTeX: problem report". Nothing arrives if they do not press send.
- **Once the portal can send email (#99):** the page sends it. The subject is "IIT Mandi LaTeX: message from" and the person's address. Reply to that email to answer them.
- **In the report:** their words, the link to the page if they left it in, the version and the browser. **Not in it:** the project's files, the log or a screenshot.

## For every report

1. Write down when it came and who takes it.
2. Send the first reply below, even if you do not know the answer yet.
3. Look for other reports of the same thing. Several at once can be an incident. Who decides that is still open (#138); messages ready to send are in [incident-tabletop-138.md](incident-tabletop-138.md).
4. Never ask for a password or a code.
5. When it is solved, note the cause in one line. A defect becomes an issue on GitHub, without names, addresses or project links.

## Case 1: "My document does not compile"

**Draft first reply for the owners to approve:**

> Thanks for reporting this. Please copy the first error from **Logs and output files**, along with the file name or picture name it mentions. Also tell us what you changed just before the compile failed. Do not send a password or post a project link publicly.

| What they see | Usual cause | Answer |
| --- | --- | --- |
| A file "not found", often a picture | It was not uploaded, is in another folder, or its name is spelled differently (capitals count) | Upload it, or correct the name in the text |
| "The latest compile failed. This is the PDF from your last successful compile." | The PDF shown is the old one | Correct the first error in the logs, then recompile |
| "Timed out" | The label does not show the cause | Often a long document, large pictures or many drawings: help page, "Long documents and compile time". If it happens again, pass on the details. |
| "Queued (#3)", with the place in the queue | The compile is in the queue; it may be delayed or stuck | Wait and note how long it stays queued. Pass it on if it remains there. |
| The PDF does not change | The latest compile may not have succeeded | Check that the latest compile succeeded. Then try **Recompile from scratch** in the Recompile menu. |
| Hindi or other letters are missing | A font or compiler setup may be involved | For Hindi: help page, "Hindi in a template". For other scripts, ask which characters and template are affected. |

**Pass on to the administrators** if a new, empty project does not compile either, if the logs show "Server Error" more than once, or if several people report it. Include the time, version, and first error. Do not put a project link in public notes.

## Case 2: "I cannot log in"

**Draft first reply for the owners to approve:**

> Thanks for reporting this. Please tell us the exact message on the page and when it happened. Also tell us whether you chose your `iitmandi.ac.in` or `students.iitmandi.ac.in` account. Do not send your password or a sign-in code. **[Support contact and reply-time details remain to be filled in.]**

| What they see | Meaning | Answer |
| --- | --- | --- |
| "Please use your IIT Mandi Google account. Other accounts cannot log in here." | A private Google account was chosen | Click the button again and choose the Institute account |
| "The Google login was cancelled. Please try again." | The sign-in was cancelled | Try again if they meant to sign in. |
| "The Google login did not work. Please try again." | The message does not identify the cause | Retry once. If it repeats, pass on the exact text and time. |
| "This email already belongs to an account linked to a different Google account. Please contact the administrators." | The address is tied to another Google account | Pass on to the administrators. Do not promise a time. |
| "Your account is suspended" | The account is suspended | Pass on to the administrators. |
| Google itself refuses the password or the second step | It is the Google account, not the portal | The person for Google accounts (gap above). The portal cannot reset it. |
| Login works, but the projects are gone | A second account is one possible cause | Ask which Institute account type they chose. Pass on the issue; do not ask for addresses in public notes. |

The DCS password page of the 8 December comment does not help while people sign in with Google. It is right again only if the portal goes back to directory passwords.

## Still to do for #140

Tell DCS in advance. Use test accounts and made-up report text only. Do not include real project links or private contact details in notes. A report may open a mail link; if it does, the reporter must send the message from their mail program.

1. **Missing picture, from the editor:** Open a disposable project while signed in. Choose **Help → Contact us**. Enter: “My practice document does not compile. The log says `File 'practice-figure.png' not found`. I expected the picture to be in my project.” Submit and send from the mail program if prompted.
2. **Cannot log in, from the login page:** Sign out and open the login page. Choose **Report a problem**. Enter: “I cannot log in. The page says `The Google login did not work. Please try again.` I tried at 14:10 IST using my made-up `students.iitmandi.ac.in` test account.” Submit and send from the mail program if prompted.

For each report, record the delivery mode and whether it included page, build, and browser details. Check whether a reply asks for enough useful information without asking for a public project link, password, or code. Fill in the times:

| Case | Sent | Arrived | Owner named | First reply | Was the report enough to act on? |
| --- | --- | --- | --- | --- | --- |
| 1. Missing picture, from the editor | | | | | |
| 2. Cannot log in, from the login page while logged out | | | | | |
