# Editing on a phone with the keyboard open (#104)

This checklist covers the checks that only a real phone can prove.
Run it after deploying a build that includes the #104 changes.
Test at 360 to 430 px wide, in portrait and landscape, on at least one Android phone (Chrome) and one iPhone (Safari).

## Automated checks already covered

From `services/web` (with the repository Node options and test runner):

- `test/frontend/features/source-editor/extensions/tooltips-reposition.test.ts`:
  checks `clampTooltipSpace`, `computeViewportScrollMargins`, `computeContextMenuPosition`, malformed/fuzz viewport bounds, and cursor scrolling when `visualViewport` shrinks while focused.
- `test/frontend/features/ide-react/components/toolbar/mobile-toolbar-actions.test.tsx`:
  checks `fitViewportHeightModifier` with `visualViewport.height`, `offsetTop`, portaled references, and tiny viewports.
- `test/frontend/features/command-palette/command-palette-root.test.tsx`:
  checks closing the command palette with its close button, including with a long Hindi query.
- `test/frontend/features/ide-react/unit/connection-manager.test.ts`:
  checks reconnect on `visibilitychange` (`visible`) and bfcache `pageshow` (`persisted: true`), skipping initial `pageshow` (`persisted: false`) and 24h inactive disconnects.
- `modules/symbol-palette/test/frontend/symbol-palette-a11y.test.tsx`:
  checks symbol palette clear button height, draw toolbar wrapping, phone canvas width cap, and `.btn-close` padding.
- `modules/bib-editor/test/frontend/bib-entry-form-a11y.test.tsx`:
  checks bibliography search shrinking, 24 px minimum button targets, and combobox clamping inside `visualViewport`.

To run the existing headless browser check across 360 to 768 px (no virtual keyboard):

```sh
CHECK_PASSWORD=... CHECK_OWNER=... node doc/testing/fixtures/browser-checks/phone.mjs <base> <outdir>
```

## Real-phone checklist

### 1. Active line and viewport with keyboard open

1. Open a multi-page `.tex` file on the Code tab.
2. Tap a line near the bottom of the screen to open the soft keyboard.
3. Confirm the line and caret stay visible above the keyboard, with a small gap.
4. Type five new lines with Enter. Confirm every new line stays above the keyboard.
5. Rotate to landscape with the keyboard open. Confirm the active line is still visible and nothing clips sideways.
6. Confirm Android Chrome shrinks the page with `interactive-widget=resizes-content`.
7. Confirm iOS Safari scrolls the caret above the keyboard via `visualViewport` without jumping while pinch-zoomed.
8. Focus the file tree filter, chat input, symbol palette search, PDF page input, and bibliography search. Confirm iOS Safari does not zoom the page in.

### 2. Toolbars and menus

1. Open the top project menu (File, Edit, Insert, View, Format, Help) and the "More options" menu while the keyboard is open. Confirm the menu stays inside the visible part and scrolls.
2. Open the editor formatting toolbar overflow (`...`) while the keyboard is open. Confirm every button stays visible and scrollable.
3. Confirm all nested submenus (for example Download) fit inside 360 px width without horizontal scroll.

### 3. Symbol palette

1. Open the symbol palette from the editor toolbar.
2. Confirm tabs, search, draw toggle, and the close button stay visible and inside 360 px width.
3. Switch to draw mode (if enabled). Confirm the drawing canvas stays at most half the width and recognised symbols stay visible beside it.
4. Draw a symbol and tap Clear. Confirm both drawing and clearing work cleanly with a finger.
5. Confirm closing the palette returns focus cleanly.

### 4. Bibliography form

1. Open a `.bib` file in Visual mode at 360 px width.
2. Confirm the search box and Add button fit on one row with no horizontal scroll.
3. Open an entry preview. Confirm the remove author, add author, drag handle, and generate key buttons are easy to tap (at least 24 px).
4. Open the Entry type picker and the Add field picker while the keyboard is open. Confirm both stay inside the visible area above or below the keyboard, do not run off the right edge, and scroll internally.

### 5. Autocomplete and inline tooltips

1. Type `\sec` in Code mode near the bottom of the screen with the keyboard open.
2. Confirm the autocomplete list stays above the keyboard and inside the screen width.
3. Confirm each autocomplete option is easy to tap (at least 24 px tall).
4. Move the cursor into math (`$a+b$`) and into a `\cite{...}` or `\ref{...}` command. Confirm the preview and command tooltip stay inside the visible screen above the keyboard.
5. Check `@mention` autocomplete in a comment input with the keyboard open.

### 6. Comments and chat

1. Open a project with comments and tracked changes.
2. Open the Review panel and the resolved comments popover. Confirm it stays inside 360 px width and scrolls vertically.
3. Confirm the resolved comments toggle button is easy to tap (at least 24 px) and stays visible.
4. Open the Chat tab. Confirm edit/delete menu buttons on your own messages are visible without hovering and can be tapped.

### 7. Dialogs and closing

1. Open and close each dialog without a physical keyboard (using its close button, Cancel button, or Close button):
   - Command palette (confirm the `x` button next to the search field closes it, and results scroll inside the area above the keyboard)
   - Settings modal
   - Share modal (including Copy link on 360 px)
   - Insert figure, Insert table, Equation editor, Accessible PDF
   - References search modal (including empty/upgrade state if shown)
   - Bibliography Add manual, Paste references, ORCID import, Delete confirm
   - Word import modal
   - Full-project Replace modal (when idle; progress modal blocks close during replacement by design)
2. Confirm no dialog overflows horizontally at 360 px.
3. Confirm every dialog's close button (`x`) is at least 24 px and easy to tap.
4. Confirm focus does not get trapped behind the keyboard.

### 8. Backgrounding and returning

1. Type a unique line (for example `bg-check-1`) and immediately switch to another app within 1 second (before the 2-second flush timer).
2. Wait 10 seconds, then return to the browser tab.
3. Reload or check from a second browser/device. Confirm `bg-check-1` was saved.
4. Turn on airplane mode, type `bg-check-2`, switch to another app for 30 seconds, return, and turn off airplane mode.
5. Confirm the editor reconnects promptly and saves `bg-check-2`.
6. Lock the phone for 3 minutes, unlock it, and return to the tab. Confirm the connection returns without waiting several minutes or needing a manual reload.

### 9. One-handed PDF view

1. Switch to the PDF tab on a 360 px phone.
2. Scroll vertically through a multi-page PDF with one thumb. Confirm smooth scrolling and no stuck horizontal wobble at fit-to-width.
3. Pinch to zoom in, pan across a line, and pinch back to fit-to-width.
4. Open the PDF overflow menu (`...`) and change the zoom level. Confirm the zoom dropdown scrolls and stays inside the visible screen, even when typing a custom zoom percentage with the keyboard open.
5. Open PDF bookmarks, tap a section, and confirm the panel closes and jumps to that section.
6. Confirm whether top-corner controls (overflow, page controls, zoom, bookmarks) are acceptable for one-handed use on your phone size. If one-handed use needs a bottom bar, track that as a separate design issue.

## Known limits not changed in #104

- All PDF toolbar controls remain at the top of the PDF pane. Moving them to a bottom bar would be a larger layout change.
- `SymbolPaletteContent` still auto-focuses the search field on open, which may open the keyboard on a phone. Changing that would affect existing desktop and accessibility expectations.
- `document-container.ts` flushes on `blur`, `pagehide`, and `visibilitychange` (`hidden`), but a browser killed before the OS sends the network packet still depends on the offline backup (`intermittent-connection-improvements`) or reconnect on return.
- A real server and real phones are required to prove keyboard animation timing, iOS Safari auto-zoom, OS background suspension, and WebSocket survival.
