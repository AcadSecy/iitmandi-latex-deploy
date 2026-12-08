# #44 post-merge check of the Visual table fix (#65)

Checked on 7 December 2026 against the image the live service runs:
`ghcr.io/acadsecy/iitmandi-latex-server:013c3b7d01d6b4353c2b1f3ac967c5a3564f3003`,
image ID `sha256:c1085c823661f874f1f69b18413d7ef6d40e794edfc64f9f4fac9e66de403ebf`
(the same ID as the running `iitmandi-latex` container). Staging `013c3b7d01`
contains the squash merge `2f30faadea`.

## Stack

A disposable compose project on the Institute host, loopback port only, fresh
Mongo and Redis volumes, staging's `deploy/server/server.env` unchanged plus the
live capacity override values, a throwaway LDAP account (glauth) and sandboxed compiles in a private Docker
daemon. No live container, volume, database or project was touched. Headless
Chromium (Playwright 1.52 in `mcr.microsoft.com/playwright/python:v1.52.0-noble`).

Four passes, each on a new project uploaded from [the fixture](fixture-main.tex)
(booktabs table with `@{}`, `p{3cm}`, a `% comment`, `\unit`, a custom macro and
`$\R^2$`; a numbered equation with `\label`/`\eqref`; a second ruled table):

| Pass | Viewport | Colour scheme | Result |
| --- | --- | --- | --- |
| desktop | 1280 x 800 | light | 39 of 39 checks passed |
| phone | 390 x 844, scale 2 | light | 39 of 39 checks passed |
| desktop-dark | 1280 x 800 | dark | 39 of 39 checks passed |
| phone-dark | 390 x 844, scale 2 | dark | 39 of 39 checks passed |

After every step the script reads the server copy of `main.tex` and compares it
byte for byte with the expected source. Raw results: `results-*.json`.
Script: [check44.py](check44.py).

## Steps and expected source

1. Code, Visual, Code with no edits: both tables open as editable grids (no
   "can't be displayed" notice) and the saved source and project zip stay
   byte-identical to the fixture (871 bytes).
2. Ctrl+V of `a&&b%%c` into the open cell box (trusted paste event): the box
   shows `a\&\&b\%\%c` with the caret at the end; saved once-escaped.
3. Ctrl+V of `x&y%z\&w` onto a selected cell that is not being edited: saved as
   `x\&y\%z\&w` (the already-escaped `\&` is not escaped again); the grid stays.
4. Ctrl+V of `x\\&y` into the open box: the pasted row separator is dropped and
   the `&` escaped, `x\&y`, caret 4.
5. `&` then `%` as the first keystrokes on a selected cell: `\&\%`, caret 4.
6. Type `ab`, Left, `&c`, then `%`: `a\&cb` with caret 4, then `a\&c\%b` with
   caret 6 (the caret stays where the user typed).
7. Ctrl+Z restores `left` in the saved source and grid; Ctrl+Y redoes it;
   Ctrl+Z then Ctrl+Shift+Z round-trips again.
8. Visual, Code after the edits: saved source unchanged.
9. Reload: the editor reopens in Visual, the grids show all five edited cells,
   and the server copy and project zip equal the expected source
   ([saved-main.tex](saved-main.tex), 881 bytes, identical in all four passes).
10. Compile: status `success`, no `!` errors or undefined references in the log,
    no `??` in the PDF. [PDF text](pdf-text.txt) contains `a&&b%%c`,
    `x&y%z&w`, `a&c%b`, `x&y Two`, `&%` with bold, `kg`, `Table 1`,
    `Equation (1)` and the equation line `E=mc 2 (1)`.

Only the five edited cells change. Everything else, including `\keep{bold}`,
`$x_1$`, `\unit{kg}`, `$\R^2$`, the row comment, `\label{eq:energy}` and the
references, is byte-identical:

```diff
-    alpha & first $x_1$ & \unit{kg} \\ % keep this comment
-    beta & \keep{bold} & $\R^2$ \\
-    gamma & plain & 3 \\
+    a\&\&b\%\%c& first $x_1$ & \unit{kg} \\ % keep this comment
+    \&\%& \keep{bold} & $\R^2$ \\
+    gamma & x\&y\%z\&w& 3 \\
...
-    One & Two \\
+    x\&y& Two \\
...
-    left & right \\
+    a\&c\%b& right \\
```

An edited cell loses the one space before the next `&`. That is the existing
cell write path (`contexts/editing-context.tsx` replaces the cell's whole
range), which #65 did not change; the PDF is unaffected.

## Screenshots and recordings

Desktop, light: [grids](desktop-02-visual-grids.png),
[open-box paste](desktop-03-open-box-paste.png),
[row separator and first key](desktop-05-separator-and-first-key.png),
[caret](desktop-06-caret-mid-text.png), [undo](desktop-07-after-undo.png),
[redo](desktop-08-after-redo.png), [after reload](desktop-10-after-reload.png),
[compiled](desktop-11-compiled.png).

Phone, light: [open-box paste](phone-03-open-box-paste.png),
[caret](phone-06-caret-mid-text.png), [after reload](phone-10-after-reload.png),
[PDF tab](phone-12-pdf-pane.png).

Dark: [desktop after reload](desktop-dark-10-after-reload.png),
[desktop compiled](desktop-dark-11-compiled.png),
[phone after reload](phone-dark-10-after-reload.png),
[phone PDF tab](phone-dark-12-pdf-pane.png).

Recordings of each full pass: [desktop](issue44-desktop.mp4),
[phone](issue44-phone.mp4), [desktop dark](issue44-desktop-dark.mp4),
[phone dark](issue44-phone-dark.mp4).

## Notes

- At 390 px the Recompile button sits on the PDF tab, so the phone passes
  compile with Ctrl+Enter from the editor and then open the PDF tab.
- Browser console: desktop passes logged one `FetchError` from an auto-compile
  request the reload aborted (nginx 499); phone passes logged the PDF viewer's
  `offsetParent is not set -- cannot scroll` while the PDF tab was hidden.
- The script waits until the user's compile queue is idle before the requested
  compile, because auto-compiles from the edits are queued one per user.
- Not checked here: the "can't be displayed" notice colours in dark mode,
  trailing comments on Insert row, and a numbered-equation menu item. These
  stay deferred to separate work, as agreed on #44.
