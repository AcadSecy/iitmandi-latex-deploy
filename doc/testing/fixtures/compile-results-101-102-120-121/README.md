# Compile result drivers for #101, #102, #120 and #121

These scripts drive a running instance through the web API and, where the check is about what the editor shows, through headless Chromium (Python Playwright). Point them at a disposable stack, never the live service. Each one writes its results as JSON and a Markdown table into the output folder, along with screenshots where it uses the browser.

`CREDS` is a file with a test user's email on line 1 and the password on line 2. `app.py` holds the shared login and API calls. Two of its helpers, used only by `scratch-121.py`, read the project's root folder id with `docker exec <mongo> mongosh`. They use the container named in `MONGO_CONTAINER`, which has no default: `scratch-121.py` stops at once when it is unset, and refuses `iitmandi-latex-mongo`, the live database on the Institute server. Point it at the throwaway stack's database only.

| Issue | Command | What it checks |
| --- | --- | --- |
| #101 | `recover-101.py BASE CREDS OUTDIR` | A chapter broken three ways, through `\include` and `\input`: an undefined command, an unclosed itemize, a missing `\input` file. Then one repair and one recompile. For each step it records the status, the PDF served, the banner, and where "Go to code location" puts the cursor, including whether the line is highlighted. |
| #102 | `matrix-102.py BASE CREDS OUTDIR [STOP_AFTER_S]` | Stop and the time limit, each with and without pages typeset. Viewer page count against `pdfinfo`, the banner, and whether Back to PDF and Download PDF are offered. The timeout cases take the server's `COMPILE_TIMEOUT`. |
| #120 | `contention-120.py BASE OUTDIR CREDS...` | Long compiles in every slot, then short ones arriving: the short ones must start within about one turn. Stopping a long compile must free its slot at once. Needs one CREDS file per user, at least slots + 2. |
| #121 | `scratch-121.py BASE CREDS OUTDIR [TEXLIVE_IMAGE]` | `.bib` and `\input` changes: a normal recompile, then Clear cached files and recompile, against a clean `latexmk` build. After each stage it reads the keys the citation picker lists (#14) and the keys the project health panel flags (#49). It also clears during a compile and after a failed build. |

Requirements: Python 3.10+, `pip install playwright && playwright install chromium`, and `pdfinfo` and `pdftotext` from poppler. `scratch-121.py` also needs Docker, for the `latexmk` comparison and the root folder lookup.
