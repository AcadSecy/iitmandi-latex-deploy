// Everyday work in the editor and project list. Usage: see README.md.
import {
  api,
  base,
  check,
  invite,
  newProject,
  open,
  removeLater,
  run,
  shot,
  step,
  text,
  until,
} from './lib.mjs'

const picture = {
  name: 'everyday.png',
  mimeType: 'image/png',
  // A solid pink rectangle. Its colour also lets us check the rendered PDF.
  buffer: Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAABAAAAAICAIAAAB/FOjAAAAAE0lEQVR4nGO4K7yWJMQwqoEWGgA8ys6BunaVNgAAAABJRU5ErkJggg==',
    'base64'
  ),
}

const button = (root, name) => root.getByRole('button', { name, exact: true })
const item = (root, name) => root.getByRole('menuitem', { name, exact: true })
const dialog = page => page.getByRole('dialog')

const paper = body =>
  '\\documentclass{article}\n\\begin{document}\n' + body + '\n\\end{document}\n'

const replace = (page, insert) =>
  page.evaluate(insert => {
    const { view } = document.querySelector('.cm-content').cmView
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert },
      userEvent: 'input',
    })
  }, insert)

const select = (page, words, offset = 0, length = words.length) =>
  page.evaluate(
    ([words, offset, length]) => {
      const { view } = document.querySelector('.cm-content').cmView
      const at = view.state.doc.toString().indexOf(words)
      if (at < 0) throw new Error(`not in the document: ${words}`)
      const anchor = at + offset
      view.focus()
      view.dispatch({
        selection: { anchor, head: anchor + length },
        scrollIntoView: true,
      })
    },
    [words, offset, length]
  )

const has = (page, words) =>
  until(
    page,
    words => {
      const view = document.querySelector('.cm-content')?.cmView?.view
      return view?.state.doc.toString().includes(words)
    },
    words
  )

async function mode(page, name) {
  await page
    .locator('.editor-toggle-switch label')
    .getByText(name, { exact: true })
    .click()
  const label =
    name === 'Visual' ? 'Visual Editor editing' : 'Source Editor editing'
  await page.locator(`.cm-content[aria-label="${label}"]`).waitFor()
}

async function toolbar(page, name) {
  const control = button(page, name).filter({ visible: true })
  const more = button(page, 'More editor toolbar items').filter({
    visible: true,
  })
  await control.or(more).first().waitFor()
  if (!(await control.isVisible())) await more.click()
  await control.click()
}

async function menu(page, name, action) {
  await page
    .locator('.menu-bar-toggle')
    .getByText(name, { exact: true })
    .click()
  await item(page, action).click()
}

async function compile(page, id) {
  const pdf = page.getByRole('toolbar', { name: 'PDF' })
  const recompile = button(pdf, 'Recompile')
  const [response] = await Promise.all([
    page.waitForResponse(
      r => {
        const url = new URL(r.url())
        return (
          url.pathname === `/project/${id}/compile` &&
          r.request().method() === 'POST' &&
          !url.searchParams.has('auto_compile')
        )
      },
      { timeout: 90000 }
    ),
    recompile.click({ timeout: 60000 }),
  ])
  const result = await response.json()
  await recompile.waitFor({ timeout: 60000 })
  return result
}

async function showLogs(page) {
  const pdf = page.getByRole('toolbar', { name: 'PDF' })
  const logs = button(pdf, 'View logs')
  const options = button(pdf, 'View options')
  if (await button(pdf, 'Back to PDF').isVisible()) return
  if (await logs.isVisible()) {
    await logs.click()
  } else {
    await options.click()
    await page
      .getByRole('dialog', { name: 'View options' })
      .getByRole('button', { name: /^Logs and output files\b/i })
      .click()
  }
}

async function review(page) {
  const tab = page.getByRole('tab', { name: 'Review panel', exact: true })
  if (
    !(await tab.evaluate(element => element.classList.contains('open-rail')))
  ) {
    await tab.click()
  }
}

const row = (page, id) => page.locator(`tr[data-project-id="${id}"]`)
const list = page => page.goto(`${base}/project`)

await run(
  {
    accounts: ['owner', 'invited'],
    chromiumOnly: 'uses the browser clipboard',
  },
  async ({ owner, invited }) => {
    const a = owner.page
    const b = invited.page
    const project = async (name, body) => {
      const id = await newProject(owner, `everyday ${name}`)
      await open(a, id)
      await mode(a, 'Code')
      if (body !== undefined) await replace(a, paper(body))
      return id
    }
    const shared = async name => {
      const id = await newProject(owner, `everyday ${name}`)
      await invite(owner, invited, id)
      await Promise.all([open(a, id), open(b, id)])
      await Promise.all([mode(a, 'Code'), mode(b, 'Code')])
      return id
    }
    const listProject = async name => {
      const id = await newProject(owner, `everyday ${name}`)
      await list(a)
      return id
    }

    await step(a, '1 figure', async () => {
      const id = await project('figure', 'A picture follows.\n')
      await select(a, 'A picture follows.', 0, 0)
      await toolbar(a, 'Insert figure')
      await button(a.getByRole('menu'), 'Upload from computer').click()
      const figure = dialog(a)
      await figure
        .locator('.uppy-Dashboard-input')
        .first()
        .setInputFiles(picture)
      await figure
        .getByRole('checkbox', { name: 'Include caption', exact: true })
        .check()
      await figure
        .getByRole('checkbox', { name: 'Include label', exact: true })
        .check()
      await button(figure, 'Insert figure').click()
      await figure.waitFor({ state: 'hidden', timeout: 30000 })

      const caption = 'A pink rectangle'
      await select(a, 'Enter Caption')
      await a.keyboard.insertText(caption)
      await select(a, 'fig:placeholder')
      await a.keyboard.insertText('fig:everyday')
      const source = await text(a)
      check(
        'the figure uses the uploaded picture, caption and label',
        /\\includegraphics(?:\[[^\n]*\])?\{(?:[^}\n]*\/)?everyday\.png\}/.test(
          source
        ) &&
          source.includes(`\\caption{${caption}}`) &&
          source.includes('\\label{fig:everyday}')
      )
      const result = await compile(a, id)
      check('the figure compiles', result.status === 'success', result.status)
      await a
        .locator('.pdfjs-viewer .textLayer')
        .getByText(caption, { exact: false })
        .waitFor({ timeout: 45000 })
      await until(
        a,
        () =>
          [...document.querySelectorAll('.pdfjs-viewer canvas')].some(
            canvas => {
              if (!canvas.width || !canvas.height) return false
              const pixels = canvas
                .getContext('2d')
                .getImageData(0, 0, canvas.width, canvas.height).data
              let pink = 0
              for (let i = 0; i < pixels.length; i += 4) {
                if (
                  pixels[i] > 200 &&
                  pixels[i + 1] < 50 &&
                  pixels[i + 2] > 140
                )
                  pink++
                if (pink >= 100) return true
              }
              return false
            }
          ),
        'pink rectangle in the PDF',
        45000
      )
      check('the picture and its caption are visible in the PDF', true)
      await shot(a, 'everyday figure')
    })

    await step(a, 'the PDF after each change', async () => {
      const id = await project('changes', 'Words of round one.\n')
      for (const round of ['one', 'two', 'three']) {
        const words = `Words of round ${round}.`
        // after the first compile only the changed text goes to the compiler
        if (round !== 'one') {
          await replace(a, paper(`${words}\n`))
          // a second compile within a second is refused
          await a.waitForTimeout(1200)
        }
        const result = await compile(a, id)
        check(
          `round ${round} compiles`,
          result.status === 'success',
          result.status
        )
        await a
          .locator('.pdfjs-viewer .textLayer')
          .getByText(words, { exact: false })
          .waitFor({ timeout: 45000 })
        check(`the PDF shows the words of round ${round}`, true)
      }
    })

    await step(a, '2 spreadsheet cells in Visual', async () => {
      await project('table', 'Marks from class.\n')
      await mode(a, 'Visual')
      await select(a, 'Marks from class.', 'Marks from class.'.length, 0)
      await toolbar(a, 'Insert table')
      const size = a.getByText('Select size', { exact: true })
      const grid = a.locator('.ol-cm-toolbar-table-grid')
      await size.or(grid).waitFor()
      if (await size.isVisible()) await size.click()
      await grid.locator('tr').nth(1).locator('td').nth(1).click()

      const cells = a.locator('.table-generator-cell')
      await owner.context.grantPermissions(['clipboard-write'])
      await a.bringToFront()
      await a.evaluate(() =>
        navigator.clipboard.writeText('Item\tMarks\r\nLab\t91\r\n')
      )
      await cells.first().click()
      await a.locator('.table-generator-cell.selected:focus').waitFor()
      await a.keyboard.press('Control+v')
      await cells.nth(3).filter({ hasText: /^91$/ }).waitFor()
      check(
        'the four pasted values are in their own cells',
        (await cells.allTextContents()).map(s => s.trim()).join('|') ===
          'Item|Marks|Lab|91'
      )
      const tableSource = /Item\s*&\s*Marks[^\n]*\n\s*Lab\s*&\s*91/
      check(
        'the paste is saved as a LaTeX table',
        tableSource.test(await text(a))
      )
    })

    for (const name of ['Code', 'Visual']) {
      await step(a, `3 citation search in ${name}`, async () => {
        await project(`citation in ${name}`, 'See this reference: \n')
        await mode(a, name)
        await select(
          a,
          'See this reference: ',
          'See this reference: '.length,
          0
        )
        if (name === 'Code') {
          await a.keyboard.insertText('\\cite{}')
          await a.keyboard.press('ArrowLeft')
          await a.keyboard.press('Alt+Space')
          await a
            .locator('.cm-tooltip-autocomplete')
            .getByRole('option', { name: /greenwade93/ })
            .waitFor()
          await a.keyboard.press('Escape')
          await a.keyboard.press('Control+Space')
        } else {
          await toolbar(a, 'Insert citation')
        }
        const picker = dialog(a)
        const search = picker.getByRole('searchbox', {
          name: 'Search the .bib files in this project',
        })
        const hit = picker.locator('.search-result-hit', {
          hasText: 'greenwade93',
        })
        await hit.waitFor()
        await search.fill('no such reference')
        await hit.waitFor({ state: 'hidden' })
        await search.fill('comprehens')
        await hit
          .locator('.hit-title .found-token', { hasText: /^Comprehens$/ })
          .waitFor()
        await hit.click()
        await button(picker, 'Insert').click()
        await has(a, 'See this reference: \\cite{greenwade93}')
        check(
          `the title search in ${name} inserts the matching key from sample.bib`,
          true
        )
      })
    }

    await step(b, '4 chat', async () => {
      const id = await shared('chat')
      for (const page of [a, b]) {
        const [history] = await Promise.all([
          page.waitForResponse(
            r =>
              new URL(r.url()).pathname === `/project/${id}/messages` &&
              r.request().method() === 'GET'
          ),
          page.getByRole('tab', { name: 'Chat', exact: true }).click(),
        ])
        check(
          'chat history loads before the message is sent',
          history.ok(),
          history.status()
        )
        await page.getByText('No messages yet', { exact: true }).waitFor()
      }
      const link = `${base}/project`
      const words = 'यह मेरा लेख है।'
      const message = `${words} ${link}`
      const input = a.getByLabel('Send a message to your collaborators…')
      await input.fill(message)
      await input.press('Enter')
      const received = b.locator('.chat p', { hasText: words })
      const anchor = received.getByRole('link', { name: link, exact: true })
      await anchor.waitFor()
      check(
        'the invited person sees the Hindi and a clickable link without a reload',
        (await received.textContent()) === message &&
          (await anchor.getAttribute('href')) === link
      )
    })

    await step(a, '5 comment and reply', async () => {
      await shared('comment')
      await select(a, 'Your abstract.', 'Your '.length, 'abstract'.length)
      await menu(a, 'Insert', 'Comment')
      const comment = 'Please check this word.'
      const reply = 'I checked it.'
      await a.locator('.review-panel-add-comment-editor .cm-content').click()
      await a.keyboard.insertText(comment)
      await button(a, 'Comment').click()
      await Promise.all([review(a), review(b)])
      const thread = page =>
        page.locator('.review-panel-entry-comment', { hasText: comment })
      await b
        .locator('.cm-content .ol-cm-change-c', { hasText: /^abstract$/ })
        .waitFor()
      await select(b, 'Your abstract.', 'Your a'.length, 0)
      const replyBox = thread(b).getByRole('textbox', {
        name: 'Reply',
        exact: true,
      })
      await replyBox.click()
      await b.keyboard.insertText(reply)
      await replyBox.press('Enter')
      await thread(a).getByText(reply, { exact: true }).waitFor()
      await button(thread(a), 'Resolve comment').click()
      await thread(a).waitFor({ state: 'hidden' })
      await thread(b).waitFor({ state: 'hidden' })
      await button(a, 'Resolved comments').click()
      const resolved = a.locator('.review-panel-resolved-comment', {
        hasText: comment,
      })
      await resolved
        .locator('.review-panel-resolved-comment-quoted-text-quote', {
          hasText: /^abstract$/,
        })
        .waitFor()
      await button(resolved, 'Re-open').click()
      await thread(b).getByText(reply, { exact: true }).waitFor()
      await thread(a).getByText(reply, { exact: true }).waitFor()
      check(
        'a comment on a word keeps its reply after resolve and reopen',
        true
      )
    })

    for (const action of ['Accept change', 'Reject change']) {
      await step(a, `6 ${action}`, async () => {
        await shared(action)
        const before = await text(a)
        await button(b, 'Editing').click()
        await b.getByRole('menuitem', { name: /^Reviewing\b/ }).click()
        await button(b, 'Reviewing').waitFor()
        await review(a)
        const line = 'Your abstract.'
        const words = 'A suggested sentence. '
        await select(b, line, 0, 0)
        await b.keyboard.insertText(words)
        await has(a, words + line)
        await select(a, words, 1, 0)
        const change = a.locator('.review-panel-entry-change', {
          hasText: words.trim(),
        })
        const mark = page =>
          page.locator('.cm-content .ol-cm-change-i', { hasText: words.trim() })
        await Promise.all([mark(a).waitFor(), mark(b).waitFor()])
        await button(change, action).click()
        await change.waitFor({ state: 'detached' })
        await Promise.all(
          [a, b].map(page => mark(page).waitFor({ state: 'detached' }))
        )
        const accepted = action === 'Accept change'
        const expected = accepted ? before.replace(line, words + line) : before
        const documents = await Promise.all([text(a), text(b)])
        check(
          `${action} updates both editors`,
          documents.every(document => document === expected)
        )
      })
    }

    await step(a, '7 project tags', async () => {
      const id = await listProject('tags')
      const name = `Everyday ${Date.now()}`
      const renamed = `${name} renamed`
      const tag = name =>
        a.locator('.tag-name').filter({ hasText: new RegExp(`^${name} \\(`) })
      let tagId
      try {
        await button(a, 'New tag').click()
        await dialog(a).getByLabel('New tag name').fill(name)
        const [created] = await Promise.all([
          a.waitForResponse(
            r =>
              new URL(r.url()).pathname === '/tag' &&
              r.request().method() === 'POST'
          ),
          button(dialog(a), 'Create').click(),
        ])
        tagId = (await created.json())._id
        const activeTag = a.locator(`.tag.active[data-tag-id="${tagId}"]`)
        await tag(name).waitFor()
        await row(a, id).getByRole('checkbox').check()
        await button(a, 'Tags').click()
        const [tagged] = await Promise.all([
          a.waitForResponse(
            r =>
              new URL(r.url()).pathname === `/tag/${tagId}/projects` &&
              r.request().method() === 'POST' &&
              r.request().postDataJSON().projectIds.includes(id)
          ),
          item(a, `Add or remove project from tag ${name}`).click(),
        ])
        check('the tag assignment is saved', tagged.ok(), tagged.status())
        await a.reload()
        await tag(name).click()
        await activeTag.waitFor()
        await row(a, id).waitFor()
        await button(a, `Open ${name} action menu`).click()
        await item(a, 'Edit').click()
        await dialog(a).getByLabel('Edit tag name').fill(renamed)
        await button(dialog(a), 'Save').click()
        await tag(renamed).waitFor()
        await a.reload()
        await activeTag.filter({ has: tag(renamed) }).waitFor()
        await row(a, id).waitFor()
        await button(a, `Open ${renamed} action menu`).click()
        await item(a, 'Delete').click()
        await button(dialog(a), 'Delete').click()
        await tag(renamed).waitFor({ state: 'detached' })
        tagId = undefined
        await list(a)
        await row(a, id).waitFor()
        check(
          'deleting the renamed tag leaves the project on the list',
          (await tag(name).count()) === 0 && (await tag(renamed).count()) === 0
        )
      } finally {
        if (tagId) {
          const removed = await api(owner, 'DELETE', `/tag/${tagId}`)
          check(
            'the test tag is removed after the step',
            removed.status === 204,
            removed.status
          )
        }
      }
    })

    for (const [action, filter] of [
      ['Archive', 'Archived projects'],
      ['Trash', 'Trash'],
    ]) {
      await step(a, `8 ${action} and restore`, async () => {
        const id = await listProject(action)
        const name = `Browser check: everyday ${action}`
        const original = row(a, id)
        await button(original, `${action}: ${name}`).click()
        await button(dialog(a), 'Confirm').click()
        await original.waitFor({ state: 'detached' })
        await button(a, filter).click()
        const restore = button(original, `Restore: ${name}`)
        await restore.waitFor()
        await a.reload()
        await restore.click()
        await original.waitFor({ state: 'detached' })
        await list(a)
        await original.waitFor()
        check(`${action} and restore move the same project between lists`, true)
      })
    }

    await step(a, '8 copy and rename', async () => {
      const words = 'Only this project has these words.'
      const id = await project('list', words)
      const mainFile = a.getByRole('treeitem', {
        name: 'main.tex',
        exact: true,
      })
      const docId = await mainFile
        .locator('[data-file-id]')
        .getAttribute('data-file-id')
      await until(
        a,
        async ([path, words]) => {
          const response = await fetch(path)
          return response.ok && (await response.text()).includes(words)
        },
        [`/Project/${id}/doc/${docId}/download`, words]
      )
      await list(a)
      const name = 'Browser check: everyday list'
      const original = row(a, id)
      const copy = 'Browser check: everyday copy'
      const renamed = 'Browser check: everyday renamed'
      await button(original, `Copy: ${name}`).click()
      await dialog(a).getByLabel('New name').fill(copy)
      const [response] = await Promise.all([
        a.waitForResponse(
          r => new URL(r.url()).pathname === `/project/${id}/clone`
        ),
        button(dialog(a), 'Copy').click(),
      ])
      const { project_id: copyId } = await response.json()
      if (!copyId) throw new Error(`copy failed: ${response.status()}`)
      removeLater(owner, copyId)
      const copied = row(a, copyId)
      await copied.getByRole('link', { name: copy, exact: true }).waitFor()
      await copied.getByRole('checkbox').check()
      const tools = a.getByRole('toolbar', { name: 'Selected projects' })
      await button(tools, 'More').click()
      await item(tools, 'Rename').click()
      await dialog(a).getByLabel('New name').fill(renamed)
      await button(dialog(a), 'Rename').click()
      await copied.getByRole('link', { name: renamed, exact: true }).waitFor()
      await a.reload()
      await copied.getByRole('link', { name: renamed, exact: true }).waitFor()
      await original.getByRole('link', { name, exact: true }).waitFor()
      await copied.getByRole('link', { name: renamed, exact: true }).click()
      await a.waitForURL(`${base}/project/${copyId}`)
      await has(a, words)
      check(
        'the renamed copy has the original text and both projects stay on the list',
        copyId !== id
      )
    })

    await step(a, '9 word count', async () => {
      const id = await project('words', 'One two three four.')
      const result = await compile(a, id)
      check(
        'the word count document compiles',
        result.status === 'success',
        result.status
      )
      await menu(a, 'File', 'Word count')
      const count = dialog(a).getByText(/^Total words:$/i)
      await count.waitFor()
      check(
        'the word count shows four words',
        (await count
          .locator(
            'xpath=self::th/following-sibling::td[1] | self::div/../following-sibling::div[1]'
          )
          .innerText()) === '4'
      )
      await button(dialog(a).locator('.modal-footer'), 'Close').click()
    })

    await step(a, '9 symbol palette', async () => {
      await project('symbols', 'A symbol: $x = y$.')
      await select(a, 'y$', 0, 1)
      await toolbar(a, 'Insert symbol')
      const palette = a.locator('.symbol-palette')
      await palette
        .getByRole('searchbox', { name: 'Search', exact: true })
        .fill('infinity')
      await palette
        .getByRole('option', { name: 'Infinity', exact: true })
        .click()
      await has(a, '$x = \\infty$')
      check('the symbol palette inserts infinity', true)
    })

    await step(a, '9 formula preview', async () => {
      await project('formula', 'The area is $a^2$.')
      await select(a, 'a^2', 1, 0)
      await a
        .locator('.ol-cm-math-tooltip svg [data-mml-node="msup"]')
        .waitFor()
      check(
        'the formula preview renders while the cursor is in the formula',
        true
      )
    })

    await step(a, '9 units and derivatives', async () => {
      await project(
        'units',
        'Speed: \\SI{5}{\\metre\\per\\second}, then \\SIrange{10}{20}{\\metre}, and $\\dv{f}{x} = \\qty{2}{\\kg}$.\n\nEnd.'
      )
      await mode(a, 'Visual')
      await select(a, 'End.', 0, 0)
      const formulas = a.locator('.cm-content .ol-cm-math')
      for (const i of [0, 1, 2]) {
        await formulas.nth(i).locator('svg').first().waitFor()
      }
      check(
        'the Visual editor shows a unit and a range in the text, and a derivative',
        (await formulas.count()) === 3 &&
          (await formulas.locator('[fill="red"]').count()) === 0
      )
      await shot(a, 'everyday units')
      await mode(a, 'Code')
    })

    await step(a, '9 spelling suggestion', async () => {
      await project('spelling', 'The adress is here.')
      await a
        .locator('.ol-cm-spelling-error', { hasText: 'adress' })
        .click({ button: 'right' })
      await item(
        a.locator('.ol-cm-spelling-context-menu-tooltip'),
        'address'
      ).click()
      await has(a, 'The address is here.')
      check('the spelling menu replaces the misspelled word', true)
    })

    await step(a, '9 British spelling', async () => {
      await project(
        'british',
        'The organisation summarises its programme in color.'
      )
      const marked = a.locator('.ol-cm-spelling-error')
      await marked.filter({ hasText: 'color' }).waitFor()
      const words = await marked.allTextContents()
      check(
        'a new project is checked in British English',
        !words.some(word => /organisation|summarises|programme/.test(word)),
        words.join(', ')
      )
    })

    await step(a, '10 log jump and correction', async () => {
      const broken = 'The value is x_1$.'
      const id = await project('log', `A short line.\n\n${broken}`)
      const line = (await text(a)).split('\n').indexOf(broken) + 1
      await select(a, '\\documentclass', 0, 0)
      await compile(a, id)
      await showLogs(a)
      const missing = a
        .locator('.log-entry[data-ruleid="hint_missing_inserted"]')
        .first()
      await button(missing, 'Go to code location').click()
      await until(
        a,
        line => {
          const { state } = document.querySelector('.cm-content').cmView.view
          return state.doc.lineAt(state.selection.main.head).number === line
        },
        line
      )
      check('the missing dollar error jumps to its source line', true)

      await select(a, broken)
      await a.keyboard.insertText('The value is $x_1$.')
      // The portal takes one compile of a project in a second
      await a.waitForTimeout(1000)
      const result = await compile(a, id)
      check(
        'the corrected document compiles',
        result.status === 'success',
        result.status
      )
      await showLogs(a)
      await a
        .locator('.error-logs-tab-header', { hasText: /^Errors\s*0$/ })
        .waitFor()
      await a
        .locator('.log-entry-header-text-error')
        .waitFor({ state: 'hidden' })
      check('the log clears the error after the correction', true)
    })

    await step(a, '11 browser history', async () => {
      const id = await listProject('history')
      const link = row(a, id).getByRole('link', {
        name: 'Browser check: everyday history',
        exact: true,
      })
      const url = `${base}/project/${id}`
      await link.click()
      await a.waitForURL(url)
      await has(a, 'Your abstract.')
      await a.goBack()
      await a.waitForURL(`${base}/project`)
      await link.waitFor()
      await a.goForward()
      await a.waitForURL(url)
      await has(a, 'Your abstract.')
      check('back and forward work between the list and editor', true)
    })

    await step(a, '11 a second tab', async () => {
      const id = await project('tabs')
      await a
        .getByRole('link', { name: 'Back to your projects', exact: true })
        .click()
      const link = row(a, id).getByRole('link', {
        name: 'Browser check: everyday tabs',
        exact: true,
      })
      const url = `${base}/project/${id}`
      const other = await owner.context.newPage()
      try {
        await other.goto(url)
        await has(other, 'Your abstract.')
        await link.click()
        await a.waitForURL(url)
        await has(a, 'Your abstract.')
        await other.bringToFront()
        await select(other, 'Your abstract.')
        await other.keyboard.insertText('Both tabs see these words.')
        await has(a, 'Both tabs see these words.')
        check('the same project syncs in two tabs', true)
      } finally {
        await other.close()
      }
    })

    await step(a, '12 a photo on the account', async () => {
      const photo = page =>
        page.getByRole('img', { name: 'Your photo', exact: true })
      await a.goto(`${base}/user/settings`)
      const add = button(a, 'Add photo')
      await add.waitFor()
      check('there is no photo at first', !(await photo(a).isVisible()))
      await a
        .locator('input[type=file][accept="image/jpeg,image/png"]')
        .setInputFiles(picture)
      await photo(a).waitFor()
      check('the photo is shown', true)
      await shot(a, 'everyday 12 photo')
      await a.reload()
      await photo(a).waitFor()
      const sizes = await photo(a).evaluate(img => [
        img.naturalWidth,
        img.naturalHeight,
      ])
      check(
        'it is there after a reload, small and square',
        sizes.join() === '256,256',
        sizes
      )
      const others = await b.context().request.get(`${base}/user/photo`)
      check('nobody else gets it', others.status() === 204, others.status())
      await button(a, 'Remove photo').click()
      await add.waitFor()
      await a.reload()
      await add.waitFor()
      check('it can be removed', !(await photo(a).isVisible()))
    })
  }
)
