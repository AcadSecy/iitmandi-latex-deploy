# Going back to an earlier version (#18)

What to do in the project history and what you then see: label a version, take back one file, a deleted file, a picture or the whole project, and undo it. How much disk the history uses is in [history-size-18.md](history-size-18.md).

**Result on 25 December 2026, build `da59481a0e`, on a throwaway copy of the portal with a made-up project:** every restore gave back exactly the files of that version, compared byte for byte, also with Hindi text. Every undo gave back exactly what was there before. Nobody else had the project open.

You need edit rights. A person who only has a share link does not get the history, and the server refuses every restore for them ([share-links-17.md](share-links-17.md)).

## 1. Label a version

A label makes a version easy to find again, for example before a submission.

1. Open the project and click **History** (the clock at the top right). The list on the right has the newest version on top. The file is in the middle, with the changes of that version marked.
2. On that version, open the three dots (**More actions**) and choose **Label this version**.
3. Type a name, in Hindi too, and click **Add label**.

*What you see:* the label stands on the version in the list. The tab **Labels** shows labelled versions only.

*Checked:* **Download this version** of a labelled version is the same project as the ZIP from that moment.

## 2. Take one file back

1. **History**, then click the version in the list. A label helps to find it.
2. Click the file on the left. The old text is in the middle.
3. Click **Restore this version** above the text.
4. The question says "Your current file will restore to the version from" and the date. Click **Restore**.

*What you see:* the editor comes back by itself with the old text. The history has a new entry on top, "Restored main.tex from:" and the date. Nothing is removed from the history.

*Checked:* `main.tex` was as in the labelled version and no other file changed.

## 3. Undo it

A restore is a normal new version, so it is undone in the same way: click the version directly below the "Restored …" entry, click the file, then **Restore this version** and **Restore**.

*Checked:* all files were as they were before step 2.

## 4. Bring back a deleted file or an old picture

1. **History**, then click a version in which the file was still there.
2. Click the file on the left. The deleted file is in that version's list although the project no longer has it.
3. **Restore this version**, then **Restore**.

*What you see:* the file is in the file list again and opens. A picture that was replaced is the old one again.

*Checked:* `sample.bib`, which had been deleted, and a picture that had been replaced by another with the same name. Both were the same as before.

## 5. Take the whole project back

1. **History**. On the version you want, open the three dots and choose **Restore project to this version**.
2. The question says "Your current project will revert to the version from" and the date. Click **Restore**.

*What you see:* the editor comes back. Every file is as it was then. Files that were added later are gone, deleted ones are back. The history has a new entry, "Restored project from" and the date.

*Checked:* text changed twice, a file deleted, a picture replaced and a file added; afterwards the four differences were gone and nothing else had changed.

To undo it, do the same with the version directly below the "Restored project" entry. *Checked:* the project from before was back, with the file that had been added.

## Repeating the check

[`fixtures/browser-checks/history.mjs`](fixtures/browser-checks/history.mjs) does all of this in a browser, compares the files and takes a picture at each step. Run it against a test copy only.
