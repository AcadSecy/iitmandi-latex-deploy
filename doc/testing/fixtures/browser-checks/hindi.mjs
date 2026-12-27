// Hindi typed through an input method, in Code and in Visual: a word goes in
// once, one undo takes it back, and typing after a slash is not disturbed by
// the menu. A reload shows that it was saved. Also checks a comment on a Hindi
// word while text is inserted before it, jumps from \ref and \cite with Hindi
// around them, and SyncTeX from a Hindi line to the PDF and back. Uses CDP for
// the input method, so it runs in Chromium only.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node hindi.mjs <base> <outdir>
import { api, check, newProject, open, run, shot, step, text } from './lib.mjs'

const count = (all, word) => all.split(word).length - 1
const CDP = 'uses CDP for the input method'

const word = 'लक्ष्यशब्द'
const citeKey = 'hindi2024'
const marker = 'SyncTarget'
const HINDI_DOC = [
  '\\documentclass[11pt,a4paper]{article}',
  '\\usepackage{fontspec}',
  '\\usepackage[english]{babel}',
  '\\babelprovide[import,onchar=ids fonts]{english}',
  '\\babelprovide[import,onchar=ids fonts]{hindi}',
  '\\babelfont[hindi]{rm}[Renderer=HarfBuzz]{Noto Sans Devanagari}',
  '\\begin{document}',
  '\\section{परिचय (१)}\\label{sec:परिचय}',
  '',
  `हिंदी क्ष\u200dत्र और ${word} का परीक्षण ०१२३। \\texttt{${marker}}\\par`,
  '\\bigskip',
  '',
  `देखिए \\ref{sec:परिचय} और उद्धरण \\cite{${citeKey}} यहाँ।`,
  '',
  '\\bibliographystyle{alpha}',
  '\\bibliography{sample}',
  '\\end{document}',
  '',
].join('\n')

const setMode = async (page, mode) => {
  await page.locator('.toggle-switch-label:visible', { hasText: mode }).click()
  await page.waitForTimeout(900)
}

const selectRange = (page, needle, offset = 0, length = needle.length) =>
  page.evaluate(
    ([needle, offset, length]) => {
      const { view } = document.querySelector('.cm-content').cmView
      const start = view.state.doc.toString().indexOf(needle)
      if (start < 0) throw new Error(`not in the document: ${needle}`)
      const anchor = start + offset
      view.focus()
      view.dispatch({
        selection: { anchor, head: anchor + length },
        scrollIntoView: true,
      })
    },
    [needle, offset, length]
  )

const openFile = async (page, name) => {
  const file = page.getByRole('treeitem', { name, exact: true })
  if (!(await file.isVisible())) {
    await page.getByRole('tab', { name: 'File tree' }).click()
  }
  await file.click()
}

const replaceSource = (page, insert) =>
  page.evaluate(insert => {
    const { view } = document.querySelector('.cm-content').cmView
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert },
      userEvent: 'input',
    })
  }, insert)

const waitForSource = (page, needle) =>
  page.waitForFunction(
    needle =>
      document
        .querySelector('.cm-content')
        ?.cmView.view.state.doc.toString()
        .includes(needle),
    needle
  )

const waitForJump = (page, needle, selection) =>
  page.waitForFunction(
    ([needle, selection]) => {
      const state = document.querySelector('.cm-content')?.cmView.view.state
      if (!state) return false
      const { from, to, head } = state.selection.main
      return (
        state.doc.lineAt(head).text.includes(needle) &&
        (selection === undefined ||
          (state.sliceDoc(from, to) === selection &&
            window.getSelection()?.toString() === selection))
      )
    },
    [needle, selection]
  )

await run({ accounts: ['owner'], chromiumOnly: CDP }, async ({ owner }) => {
  const { page, context } = owner
  const cdp = await context.newCDPSession(page)
  const menus = () => page.locator('.cm-tooltip-autocomplete').count()
  // what an input method shows while a word is being typed, and then the word
  const compose = async parts => {
    for (const part of parts) {
      const end = part.length
      await cdp.send('Input.imeSetComposition', {
        text: part,
        selectionStart: end,
        selectionEnd: end,
      })
      await page.waitForTimeout(120)
    }
  }
  const finish = async word => {
    await cdp.send('Input.insertText', { text: word })
    await page.waitForTimeout(500)
  }
  // a new empty line after the abstract, with the cursor in it
  const emptyLine = async () => {
    await page.evaluate(() => {
      const { view } = document.querySelector('.cm-content').cmView
      const phrase = 'Your abstract.'
      const from = view.state.doc.toString().indexOf(phrase) + phrase.length
      view.focus()
      view.dispatch({
        changes: { from, insert: '\n\n' },
        selection: { anchor: from + 2 },
        userEvent: 'input',
      })
    })
    await page.waitForTimeout(500)
  }

  for (const mode of ['Code', 'Visual']) {
    await step(page, `Hindi in ${mode}`, async () => {
      // Each round has its own project, so it never sees the other one's words
      const id = await newProject(owner, `Hindi in ${mode}`)
      await open(page, id)
      await setMode(page, mode)

      await emptyLine()
      const before = await text(page)
      await compose(['ह', 'हि', 'हिं', 'हिंद'])
      await finish('हिंदी')
      let now = await text(page)
      check(
        `${mode}: a Hindi word goes in once`,
        count(now, 'हिंदी') === 1 && now.replace('हिंदी', '') === before
      )
      await page.keyboard.press('Control+z')
      await page.waitForTimeout(400)
      now = await text(page)
      check(
        `${mode}: undo takes the word back`,
        !now.includes('हिंदी'),
        now === before ? 'the text is as before' : 'other text changed too'
      )

      await emptyLine()
      await page.keyboard.type('/')
      await page.waitForTimeout(900)
      const shown = await menus()
      await shot(page, `hindi ${mode} menu`)
      if (mode === 'Code') {
        check('Code: a slash opens the menu', shown > 0, `${shown} menus`)
      } else {
        // modules/slash-insert leaves Visual out on purpose
        check(
          'Visual: a slash opens no menu, as intended',
          shown === 0,
          `${shown} menus`
        )
      }
      await compose(['स', 'सू', 'सूच'])
      const during = await menus()
      await shot(page, `hindi ${mode} typing`)
      await finish('सूची')
      check(
        `${mode}: Hindi after the slash stays as typed`,
        count(await text(page), '/सूची') === 1,
        `menus before the word ${shown}, while typing it ${during}`
      )
      await page.keyboard.press('Escape')
      await page.waitForTimeout(250)
      await page.keyboard.type(' ok')
      await page.waitForTimeout(400)
      const typed = await text(page)
      check(
        `${mode}: after Escape the typing goes on in the text`,
        typed.includes('/सूची ok'),
        `${await menus()} menus`
      )
      const focused = await page.evaluate(
        () => document.activeElement?.closest('.cm-content') != null
      )
      check(`${mode}: the text still has the focus`, focused)

      await page.waitForTimeout(1500)
      await open(page, id)
      const saved = await text(page)
      check(
        `${mode}: the Hindi is still there after a reload`,
        saved === typed && count(saved, '/सूची ok') === 1
      )
    })
  }

  const id = await newProject(owner, 'Hindi comment, jumps and SyncTeX')
  await open(page, id)
  await setMode(page, 'Code')
  await replaceSource(page, HINDI_DOC)
  await openFile(page, 'sample.bib')
  await waitForSource(page, '@article')
  await replaceSource(
    page,
    `% हिंदी ०१२३\n@misc{${citeKey}, title={परिचय}, year={2024}}\n`
  )
  await openFile(page, 'main.tex')
  await waitForSource(page, word)

  await step(page, 'Hindi comment stays on its word', async () => {
    const prefix =
      '% اردو کتاب\u200cخانه ۰۱۲۳ العربية ٠١٢٣\nशुरुआत क्ष\u200dत्र ०१२३ '
    const message = 'مقدمة (١) کتاب\u200cخانه\nहिंदी क्ष\u200dत्र १'
    await selectRange(page, word)
    await page.evaluate(() =>
      window.dispatchEvent(new Event('add-new-review-comment'))
    )
    const input = page.locator('.review-panel-add-comment-editor .cm-content')
    await input.click()
    await page.keyboard.insertText(message)
    const directions = await input
      .locator('.cm-line')
      .evaluateAll(lines => lines.map(line => getComputedStyle(line).direction))
    check(
      'comment input gives each line its own direction',
      directions.join(',') === 'rtl,ltr',
      directions
    )
    await page.getByRole('button', { name: 'Comment', exact: true }).click()

    const body = page.locator('.review-panel-comment-body', {
      hasText: 'مقدمة',
    })
    await body.waitFor()
    const checkWord = async name => {
      const marks = page.locator('.cm-content .ol-cm-change-c')
      await marks.first().waitFor()
      const marked = (await marks.allTextContents()).join('')
      check(name, marked === word, JSON.stringify(marked))
    }
    await checkWord('comment marks the Hindi word')
    check(
      'saved comment keeps its text and direction',
      (await body.textContent()) === message &&
        (await body.evaluate(el => getComputedStyle(el).direction)) === 'rtl'
    )
    await shot(page, 'hindi comment before')

    // Type through another live editor so the comment must follow a remote edit.
    const other = await context.newPage()
    try {
      await open(other, id)
      await setMode(other, 'Code')
      await selectRange(other, 'हिंदी क्ष\u200dत्र', 0, 0)
      await other.keyboard.insertText(prefix)
      await waitForSource(page, prefix)
      await checkWord('comment stays on the Hindi word after typing before it')
      await shot(page, 'hindi comment after')
    } finally {
      await other.close()
    }

    await open(page, id)
    const review = page.getByRole('tab', { name: 'Review panel' })
    if (!(await review.evaluate(tab => tab.classList.contains('open-rail')))) {
      await review.click()
    }
    await body.waitFor()
    await waitForSource(page, prefix)
    await checkWord('comment stays on the Hindi word after a reload')
  })

  await step(page, 'Hindi ref jump', async () => {
    await setMode(page, 'Visual')
    await selectRange(page, '\\ref{sec:परिचय}', '\\ref{s'.length, 0)
    await page.getByRole('button', { name: 'Go to target' }).click()
    await waitForJump(page, '\\label{sec:परिचय}', 'sec:परिचय')
    check('ref with Hindi around it jumps to its label', true)
    await shot(page, 'hindi ref jump')
  })

  await step(page, 'Hindi cite jump', async () => {
    await selectRange(page, `\\cite{${citeKey}}`, '\\cite{h'.length, 0)
    const tooltip = page.locator('.ol-cm-command-tooltip')
    const citeButton = tooltip.getByRole('button', {
      name: 'Open entry in sample.bib',
    })
    await citeButton.waitFor({ timeout: 15000 })
    const details = await tooltip.innerText()
    check(
      'cite with Hindi around it shows the entry details',
      details.includes('परिचय') && details.includes('2024'),
      details
    )
    await citeButton.click()
    await waitForJump(page, `@misc{${citeKey},`, citeKey)
    check('cite with Hindi around it opens sample.bib at the entry', true)
    await shot(page, 'hindi cite jump')
  })

  await step(page, 'Hindi line to PDF and back', async () => {
    const settings = await api(owner, 'POST', `/project/${id}/settings`, {
      compiler: 'lualatex',
    })
    if (settings.status !== 204) {
      throw new Error(`could not set LuaLaTeX: ${settings.status}`)
    }
    await openFile(page, 'main.tex')
    await waitForSource(page, word)
    await setMode(page, 'Code')
    const [compiled] = await Promise.all([
      page.waitForResponse(
        response =>
          new URL(response.url()).pathname === `/project/${id}/compile` &&
          response.request().method() === 'POST',
        { timeout: 90000 }
      ),
      page
        .getByRole('button', { name: 'Recompile', exact: true })
        .first()
        .click(),
    ])
    const { status } = await compiled.json()
    if (!compiled.ok() || status !== 'success') {
      throw new Error(`compile failed: ${compiled.status()} ${status}`)
    }

    const pdfWord = page.locator('.pdfViewer .textLayer span', {
      hasText: marker,
    })
    await pdfWord.waitFor({ timeout: 30000 })
    await selectRange(page, word, 0, 0)
    // Let CodeMirror send the new cursor position and the PDF pane read it.
    await page.evaluate(
      () =>
        new Promise(resolve =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        )
    )
    const [line, beforeWord] = await page.evaluate(() => {
      const { state } = document.querySelector('.cm-content').cmView.view
      const pos = state.selection.main.head
      const line = state.doc.lineAt(pos)
      return [line.number, line.text.slice(0, pos - line.from)]
    })
    const bytes = Buffer.byteLength(beforeWord)

    const [forward] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === `/project/${id}/sync/code`
      ),
      page.getByRole('button', { name: 'Go to code location in PDF' }).click(),
    ])
    const query = new URL(forward.url()).searchParams
    check(
      'sync to PDF sends the byte column of the Hindi line',
      query.get('line') === String(line) &&
        query.get('column') === String(bytes) &&
        bytes > beforeWord.length,
      `line ${query.get('line')}, column ${query.get('column')}, expected byte column ${bytes}`
    )
    const { pdf } = await forward.json()
    const highlight = page
      .locator(
        '.pdfViewer > div[style*="rgb(255, 255, 0)"][style*="opacity: 0.5"]'
      )
      .first()
    await highlight.waitFor()
    const box = await highlight.boundingBox()
    const printed = await pdfWord.boundingBox()
    const pageNumber = await pdfWord.evaluate(el =>
      Number(el.closest('.page').dataset.pageNumber)
    )
    check(
      'sync to PDF highlights the Hindi line',
      forward.ok() &&
        pdf[0]?.page === pageNumber &&
        box &&
        printed &&
        Math.abs(box.y + box.height / 2 - printed.y - printed.height / 2) <
          1.5 * printed.height
    )
    await shot(page, 'hindi synctex pdf')

    // Move away so a correct response alone cannot pass the return check.
    await selectRange(page, '\\begin{document}', 0, 0)
    const [reverse] = await Promise.all([
      page.waitForResponse(
        r => new URL(r.url()).pathname === `/project/${id}/sync/pdf`
      ),
      pdfWord.dblclick(),
    ])
    const { code } = await reverse.json()
    await waitForJump(page, word)
    check(
      'sync from PDF returns to the Hindi line in main.tex',
      reverse.ok() && code[0]?.file === 'main.tex' && code[0]?.line === line,
      JSON.stringify(code[0])
    )
    await shot(page, 'hindi synctex back')
  })
})
