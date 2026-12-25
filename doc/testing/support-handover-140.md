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

> Thank you for writing. Your text is saved, a failed compile does not change it. Please send me: 1. the link to the project, 2. the first error in the logs next to the PDF, copied as text, 3. what you changed last. If you agree, open Share and invite me as a viewer, so that I can look at it.

| What they see | Usual cause | Answer |
| --- | --- | --- |
| A file "not found", often a picture | It was not uploaded, is in another folder, or its name is spelled differently (capitals count) | Upload it, or correct the name in the text |
| "The latest compile failed. This is the PDF from your last successful compile." | The PDF shown is the old one | Correct the first error in the logs, then recompile |
| "Timed out" | A long document, large pictures, many drawings | Help page, "Long documents and compile time" |
| "Queued" with a number on the button | Many people compile at once | Wait. It starts on its own. |
| The PDF does not change | Old intermediate files | **Recompile from scratch** in the Recompile menu |
| Hindi or other letters are missing | The font or the compiler | Help page, "Hindi in a template" |

**Pass on to the administrators** if a new, empty project does not compile either, if the logs show "Server Error" more than once, or if several people report it. Send the project link, the time, the version and the first error.

## Case 2: "I cannot log in"

> Thank you for writing. Your projects are safe. Please log in with the Google account of your iitmandi.ac.in or students.iitmandi.ac.in address. If it still fails, send me: 1. the exact message on the page, 2. the address you chose, 3. the time, and whether other Google pages open with that account. Please do not send your password.

| What they see | Meaning | Answer |
| --- | --- | --- |
| "Please use your IIT Mandi Google account. Other accounts cannot log in here." | A private Google account was chosen | Click the button again and choose the Institute account |
| "The Google login was cancelled." | The Google page was closed | Try again |
| "The Google login did not work." | A fault on the way | Try once more. If it stays, pass on to the administrators. |
| "This email already belongs to an account linked to a different Google account." | The address is tied to another Google account | Pass on to the administrators. Do not promise a time. |
| "Your account is suspended" | An administrator did this | Pass on to the administrators |
| Google itself refuses the password or the second step | It is the Google account, not the portal | The person for Google accounts (gap above). The portal cannot reset it. |
| Login works, but the projects are gone | Often a second, empty account under another address | Ask for both addresses, pass on to the administrators |

The DCS password page of the 8 December comment does not help while people sign in with Google. It is right again only if the portal goes back to directory passwords.

## Still to do for #140

Two made-up reports, one for each case, with DCS told in advance. Fill in the times:

| Case | Sent | Arrived | Owner named | First reply | Was the report enough to act on? |
| --- | --- | --- | --- | --- | --- |
| 1. Missing picture, from the editor | | | | | |
| 2. Cannot log in, from the login page while logged out | | | | | |
