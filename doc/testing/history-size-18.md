# How much disk the project history uses (#18)

Measured on 24 December 2026 on a disposable copy of the merged code (`c7ec672ad2`), not on the Institute server.

**Result:** a week of heavy writing on one chapter adds less than 50 KB of history, next to the uploaded files. But the server never removed the copies it replaces, and those took ten times more. They are now removed every night.

## What was wrong

The newest part of a project's history is one file. Each time the history is saved, that file is written again under a new name, and the one before is only marked as old. The same happens to the history of a project that is deleted for good. The history service comes with a command that removes files marked as old, but:

- no scheduled job ran it, and
- it stopped with `Unable to acquire a connection`, because it asked a Postgres database first, and this server has none.

So every replaced copy stayed on the disk, and so did the typed text of projects that had been deleted for good.

## A week of writing

A script types into a chapter over the real editor connection. Each change is confirmed before the next one is sent. A "day" is 1,000 or 1,500 changes of 1 to 6 letters, one in ten a deletion; after each of the five days the history is opened, which saves it.

| Chapter | Changes | How often the writer jumps to another place | History before the clean-up | After |
| --- | ---: | --- | ---: | ---: |
| 75 KB | 7,500 | 2 in 100 changes | 171 KB in 26 files | 13 KB in 1 file |
| 75 KB | 5,000 | 25 in 100 changes | 238 KB in 16 files | 29 KB in 1 file |
| 75 KB | 7,500 | 25 in 100 changes | 435 KB in 27 files | 44 KB in 2 files |
| 419 KB | 5,000 | 2 in 100 changes | 75 KB in 16 files | 9 KB in 1 file |

Besides this, the project keeps every uploaded file, and a full copy of a text now and then: 139 KB for the 75 KB chapter and the project's logo.

On the whole test server, 793 old files were removed and the space of all histories (without uploaded files) went from 11.9 MB to 1.0 MB.

## After the clean-up

- Five of these projects: every one of 13 versions from the first to the last can still be read, and the changes between two of them add up to the next one.
- A project deleted for good: before the clean-up one file with its text was left, afterwards none.
- Files that became old less than a day ago stay. A backup taken in between is therefore complete.

## Estimate for 3,500 users

If all 3,500 wrote this much every week of a 16-week semester, the text history would take 3,500 × 16 × 44 KB = about 2.5 GB, instead of about 24 GB with the replaced copies. Uploaded pictures and PDFs matter more: each version of each is kept for as long as the project. [Disk runway](disk-runway-118.md) covers those.

## Not measured

A real person's project over a real week, and how many old files are on the Institute server now. The first night's log (`project-history-delete-replaced.log` in the app container) will show the number.
