// "Tidy indentation" (#265) and "My snippets" (#260) in a running editor.
// It uploads projects/tidy-and-snippets, tidies main.tex and compiles before
// and after, then saves a snippet, uses it in two projects and checks that a
// second user does not see it. It deletes its projects and snippets at the end.
// usage: CHECK_PASSWORD=... node snippets-and-tidy.mjs <base> <login> <outdir>
// A second user for the last check: SECOND_LOGIN and SECOND_PASSWORD (the
// check is reported as failed when they are not set).
import { createRequire } from 'node:module'
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
const { chromium } = createRequire(import.meta.url)('playwright')
const [base, login, out] = process.argv.slice(2)
fs.mkdirSync(out, { recursive: true })
const results = []
const check = (name, ok, detail = '') => {
  results.push({ name, ok: !!ok, detail: String(detail).slice(0, 400) })
  console.log(ok ? 'PASS' : 'FAIL', name, '|', String(detail).slice(0, 200))
}
const browser = await chromium.launch()
const ctx = await browser.newContext({
  viewport: { width: 1400, height: 860 },
  deviceScaleFactor: 2,
})
let page = await ctx.newPage()
const consoleErrors = []
const failedRequests = []
const watch = p => {
  p.on('console', m => {
    if (m.type() === 'error') consoleErrors.push(m.text().slice(0, 200))
  })
  p.on('pageerror', e => consoleErrors.push('pageerror: ' + String(e).slice(0, 200)))
  // which requests failed, so that console errors can be told apart
  p.on('response', r => {
    if (r.status() >= 400) {
      const line = `${r.status()} ${r.request().method()} ${new URL(r.url()).pathname}`
      r.text()
        .then(text => failedRequests.push(`${line} ${text.slice(0, 120)}`))
        .catch(() => failedRequests.push(line))
    }
  })
}
watch(page)
const shot = name => page.screenshot({ path: `${out}/${name}.png` })
const step = async (name, fn) => {
  try {
    await fn()
  } catch (error) {
    check(name, false, String(error).split('\n')[0])
    await page.screenshot({ path: `${out}/fail-${name.replace(/\W+/g, '-')}.png` }).catch(() => {})
    await page.keyboard.press('Escape').catch(() => {})
  }
}
const menu = async (top, item) => {
  await page.locator('.menu-bar-toggle', { hasText: new RegExp(`^${top}$`) }).click()
  await page.getByRole('menuitem', { name: item, exact: true }).first().click()
}
// runs a command from the command palette (Ctrl+P)
const palette = async label => {
  await page.locator('.cm-content').first().click()
  await page.keyboard.press('Control+p')
  await page.keyboard.type(label, { delay: 30 })
  await page.waitForTimeout(500)
  await page.keyboard.press('Enter')
}
// the editor's own document, not what is drawn on screen
const docText = () =>
  page.evaluate(() => document.querySelector('.cm-content').cmView.view.state.doc.toString())
const setCursor = (needle, offset = 0) =>
  page.evaluate(
    ([needle, offset]) => {
      const view = document.querySelector('.cm-content').cmView.view
      const i = view.state.doc.toString().indexOf(needle)
      if (i < 0) throw new Error(`not in the document: ${needle}`)
      view.dispatch({ selection: { anchor: i + offset } })
      view.focus()
    },
    [needle, offset]
  )
const selection = () =>
  page.evaluate(() => {
    const { state } = document.querySelector('.cm-content').cmView.view
    const { from, to } = state.selection.main
    return { from, to, text: state.sliceDoc(from, to) }
  })
const csrfFetch = (url, options = {}) =>
  page.evaluate(
    async ([url, options]) => {
      const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
      const r = await fetch(url, {
        ...options,
        headers: { 'Content-Type': 'application/json', 'X-Csrf-Token': csrf },
      })
      const text = await r.text()
      let body = null
      try {
        body = JSON.parse(text)
      } catch {}
      return { status: r.status, body }
    },
    [url, options]
  )

const signIn = async (email, password) => {
  await page.goto(base + '/login')
  await page.fill('#email', email)
  await page.fill('#password', password)
  await Promise.all([page.waitForURL(/\/project/), page.click('button[type=submit]')])
}
await signIn(login, process.env.CHECK_PASSWORD)

// the test project, zipped from its folder next to this script
const zip = execFileSync('python3', [
  '-I',
  '-c',
  'import io,os,sys,zipfile\nb=io.BytesIO()\nz=zipfile.ZipFile(b,"w")\nfor r,_,fs in os.walk(sys.argv[1]):\n  for f in fs:\n    p=os.path.join(r,f)\n    z.write(p,os.path.relpath(p,sys.argv[1]))\nz.close()\nsys.stdout.buffer.write(b.getvalue())',
  new URL('./projects/tidy-and-snippets/', import.meta.url).pathname,
])
const upload = name =>
  page.evaluate(
    async ([b64, name]) => {
      const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
      const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
      const form = new FormData()
      form.append('name', name)
      form.append('qqfile', new Blob([bytes]), name)
      const r = await fetch('/project/new/upload', {
        method: 'POST',
        body: form,
        headers: { 'X-Csrf-Token': csrf },
      })
      return await r.json()
    },
    [zip.toString('base64'), name]
  )
const projects = []
const openProject = async id => {
  await page.goto(`${base}/project/${id}`)
  await page.locator('.cm-content').first().waitFor({ timeout: 60000 })
  await page.waitForTimeout(3000)
}
const up = await upload('tidy-and-snippets.zip')
check('project uploaded from a ZIP', up.success, up.project_id)
projects.push(up.project_id)
await openProject(up.project_id)

// compiles and returns the page count (from the log) and the word count
const compile = async label => {
  const resp = page.waitForResponse(
    r => /\/compile\?/.test(r.url()) && r.request().method() === 'POST',
    { timeout: 180000 }
  )
  await page.getByRole('button', { name: 'Recompile' }).first().click()
  const body = await (await resp).json()
  await page.waitForTimeout(3000)
  await shot(`compiled-${label}`)
  const log = (body.outputFiles || []).find(f => f.path === 'output.log')
  const logText = log
    ? await page.evaluate(async url => (await fetch(url)).text(), log.url)
    : ''
  const pages = Number(/Output written on \S+ \((\d+) pages?/.exec(logText)?.[1])
  const words = await page.evaluate(async id => {
    const r = await fetch(`/project/${id}/wordcount`)
    return (await r.json())?.texcount?.textWords
  }, projects[0])
  return { status: body.status, pages, words }
}

// ---- #265 Tidy indentation
const verbatimBlock = text =>
  text.slice(text.indexOf('\\begin{verbatim}'), text.indexOf('\\end{verbatim}') + 14)
const lead = line => /^[ \t]*/.exec(line)[0]
let original = ''
let tidied = ''
await step('tidy indentation', async () => {
  const before = await compile('before-tidy')
  check(
    'the fixture compiles before tidying',
    before.status === 'success' && before.pages > 0,
    JSON.stringify(before)
  )
  original = await docText()

  // the Format menu offers it too; this opens and cancels it
  await menu('Format', 'Tidy indentation')
  const dialog = page.getByRole('dialog').filter({ hasText: 'Tidy indentation' })
  await dialog.waitFor({ timeout: 10000 })
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await dialog.waitFor({ state: 'hidden' })
  check('the Format menu has Tidy indentation', true)

  await palette('Tidy indentation')
  await dialog.waitFor({ timeout: 10000 })
  const table = dialog.getByRole('table', { name: 'Lines that change' })
  const rows = await table.locator('tbody tr').count()
  await shot('tidy-1-preview')
  check('the dialog shows the lines that change before applying', rows > 5, `${rows} lines`)
  check(
    'nothing changes before Apply',
    (await docText()) === original,
    'document unchanged while the preview is open'
  )
  await dialog.getByRole('button', { name: 'Apply' }).click()
  await dialog.waitFor({ state: 'hidden' })
  await page.waitForTimeout(500)
  tidied = await docText()
  await shot('tidy-2-applied')

  const a = original.split('\n')
  const b = tidied.split('\n')
  check(
    'only whitespace at the start of lines changed',
    a.length === b.length && a.every((line, i) => line.trimStart() === b[i].trimStart()),
    `${a.filter((line, i) => line !== b[i]).length} lines changed`
  )
  check(
    'the verbatim block is byte for byte the same',
    verbatimBlock(tidied) === verbatimBlock(original),
    JSON.stringify(verbatimBlock(tidied)).slice(0, 200)
  )
  const items = b.filter(line => /^\s*\\item /.test(line))
  const outer = items.filter(line => !/nested/i.test(line)).map(lead)
  const inner = items.filter(line => /nested/i.test(line)).map(lead)
  check(
    'the itemize is indented consistently, the nested one a step further',
    outer.length === 3 &&
      inner.length === 2 &&
      new Set(outer).size === 1 &&
      new Set(inner).size === 1 &&
      inner[0].length > outer[0].length &&
      outer[0].length > 0,
    JSON.stringify({ outer, inner })
  )
  check(
    'comment lines stay where they were',
    b.includes('% this comment stays where it is')
  )

  const after = await compile('after-tidy')
  check(
    'the same page count and word count after tidying',
    after.status === 'success' && after.pages === before.pages && after.words === before.words,
    `before ${JSON.stringify(before)}; after ${JSON.stringify(after)}`
  )

  await page.locator('.cm-content').first().click()
  await page.keyboard.press('Control+z')
  await page.waitForTimeout(800)
  const undone = await docText()
  await shot('tidy-3-undone')
  check('one Undo brings back the original text exactly', undone === original, `${undone.length} vs ${original.length} characters`)
})

// ---- #260 My snippets
const SNIPPET_NAME = '\\myfig'
const SNIPPET_BODY = [
  '\\begin{figure}[h]',
  '\t\\centering',
  '\t\\includegraphics[width=0.6\\linewidth]{${2:file}}',
  '\t\\caption{${1:caption}}',
  '\\end{figure}',
].join('\n')
const mySnippets = async () => (await csrfFetch('/user/snippets')).body?.snippets || []
let snippetId = null
const firstPage = page

// types a command on a new line above \end{document} and returns the options
const typeAndList = async typed => {
  await setCursor('\\end{document}', 0)
  await page.keyboard.press('Enter')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.type(typed, { delay: 60 })
  const popup = page.locator('.cm-tooltip-autocomplete li')
  await popup.first().waitFor({ timeout: 5000 }).catch(() => {})
  return await popup.allTextContents()
}

await step('save a snippet', async () => {
  // a snippet of that name left over from an earlier run
  for (const old of (await mySnippets()).filter(s => s.name === SNIPPET_NAME)) {
    await csrfFetch(`/user/snippets/${old.id}`, { method: 'DELETE' })
  }
  await menu('Insert', 'My snippets…')
  const dialog = page.getByRole('dialog').filter({ hasText: 'My snippets' })
  await dialog.waitFor({ timeout: 10000 })
  check('the Insert menu opens My snippets', true)
  await dialog.getByRole('button', { name: 'Close' }).last().click()
  await dialog.waitFor({ state: 'hidden' })

  await palette('My snippets')
  await dialog.waitFor({ timeout: 10000 })
  await dialog.getByRole('button', { name: 'New snippet' }).click()
  const form = page.getByRole('dialog').filter({ hasText: 'New snippet' })
  await form.getByLabel('Name').fill(SNIPPET_NAME)
  await form.getByLabel('LaTeX').fill(SNIPPET_BODY)
  await shot('snippets-1-new')
  await form.getByRole('button', { name: 'Save' }).click()
  await dialog.getByRole('listitem').filter({ hasText: SNIPPET_NAME }).waitFor({ timeout: 10000 })
  await shot('snippets-2-saved')
  const saved = (await mySnippets()).find(s => s.name === SNIPPET_NAME)
  snippetId = saved?.id
  check(
    'My snippets saves \\myfig with its tab stops on the server',
    saved?.body === SNIPPET_BODY,
    JSON.stringify(saved).slice(0, 200)
  )
  await dialog.getByRole('button', { name: 'Close' }).last().click()
  await dialog.waitFor({ state: 'hidden' })
})

const expectCompletion = async label => {
  const options = await typeAndList('\\myf')
  await shot(`snippets-${label}-completion`)
  check(
    `${label}: typing \\myf offers \\myfig`,
    options.some(o => o.includes(SNIPPET_NAME)),
    JSON.stringify(options).slice(0, 200)
  )
  await page
    .locator('.cm-tooltip-autocomplete li', { hasText: SNIPPET_NAME })
    .first()
    .click()
  await page.waitForTimeout(500)
  const text = await docText()
  const { text: chosen } = await selection()
  check(
    `${label}: accepting it inserts the body with the cursor on "caption"`,
    text.includes('\\caption{caption}') &&
      text.includes('\\includegraphics[width=0.6\\linewidth]{file}') &&
      chosen === 'caption',
    `selected ${JSON.stringify(chosen)}`
  )
  await page.keyboard.press('Escape')
}

await step('complete a snippet', async () => {
  await expectCompletion('first project')
  // and in the slash menu
  const options = await typeAndList('/myf')
  await shot('snippets-3-slash-menu')
  check(
    'the slash menu lists \\myfig under My snippets',
    options.some(o => o.includes(SNIPPET_NAME)),
    JSON.stringify(options).slice(0, 200)
  )
  await page.keyboard.press('Escape')
})

await step('snippet in another project', async () => {
  const second = await upload('tidy-and-snippets-2.zip')
  projects.push(second.project_id)
  await openProject(second.project_id)
  await page.reload()
  await page.locator('.cm-content').first().waitFor({ timeout: 60000 })
  await page.waitForTimeout(3000)
  await expectCompletion('another project after a reload')
})

await step('a second user', async () => {
  if (!process.env.SECOND_LOGIN || !process.env.SECOND_PASSWORD) {
    throw new Error('set SECOND_LOGIN and SECOND_PASSWORD for this check')
  }
  const other = await browser.newContext({ viewport: { width: 1400, height: 860 } })
  page = await other.newPage()
  watch(page)
  try {
    await signIn(process.env.SECOND_LOGIN, process.env.SECOND_PASSWORD)
    check(
      'a second user has an empty snippet list',
      (await mySnippets()).length === 0,
      JSON.stringify(await mySnippets()).slice(0, 200)
    )
    if (snippetId) {
      const put = await csrfFetch(`/user/snippets/${snippetId}`, {
        method: 'PUT',
        body: JSON.stringify({ name: SNIPPET_NAME, body: 'taken over' }),
      })
      const del = await csrfFetch(`/user/snippets/${snippetId}`, { method: 'DELETE' })
      check(
        "a second user cannot change or delete the first user's snippet",
        put.status === 404 && del.status === 404,
        `PUT ${put.status}, DELETE ${del.status}`
      )
    }
    const theirs = await upload('tidy-and-snippets-other.zip')
    await openProject(theirs.project_id)
    await palette('My snippets')
    const dialog = page.getByRole('dialog').filter({ hasText: 'My snippets' })
    await dialog.waitFor({ timeout: 10000 })
    await dialog.getByText(/You have no snippets yet/).waitFor({ timeout: 10000 })
    await shot('snippets-4-second-user')
    check('the second user sees no snippets in the dialog', true)
    const options = await typeAndList('\\myf')
    check(
      'typing \\myf offers no \\myfig to the second user',
      !options.some(o => o.includes(SNIPPET_NAME)),
      JSON.stringify(options).slice(0, 200)
    )
    await page.evaluate(async id => {
      const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
      await fetch(`/project/${id}`, { method: 'DELETE', headers: { 'X-Csrf-Token': csrf } })
    }, theirs.project_id)
  } finally {
    await other.close()
    page = firstPage
  }
  const mine = (await mySnippets()).find(s => s.id === snippetId)
  check(
    "the first user's snippet is unchanged",
    mine?.body === SNIPPET_BODY,
    JSON.stringify(mine).slice(0, 120)
  )
})

// the second user's PUT and DELETE are meant to answer 404; a failed request
// is also logged to the console, so it is judged by failedRequests instead
const unexpectedRequests = failedRequests.filter(
  r => !/^404 (PUT|DELETE) \/user\/snippets\//.test(r)
)
const unexpectedConsole = consoleErrors.filter(
  e => !/favicon|ERR_ABORTED|Failed to load resource/.test(e)
)
check(
  'no unexpected console errors or failed requests',
  unexpectedConsole.length === 0 && unexpectedRequests.length === 0,
  [...unexpectedConsole, ...unexpectedRequests].slice(0, 5).join(' | ')
)
fs.writeFileSync(
  `${out}/results.json`,
  JSON.stringify({ at: new Date().toISOString(), results, consoleErrors, failedRequests }, null, 2)
)
// leave nothing behind
if (snippetId) {
  await csrfFetch(`/user/snippets/${snippetId}`, { method: 'DELETE' }).catch(() => {})
}
for (const id of projects) {
  await page.evaluate(async id => {
    const csrf = document.querySelector('meta[name="ol-csrfToken"]').content
    await fetch(`/project/${id}`, { method: 'DELETE', headers: { 'X-Csrf-Token': csrf } })
  }, id)
}
await browser.close()
console.log(results.filter(r => r.ok).length + ' of ' + results.length + ' passed')
process.exitCode = results.every(r => r.ok) ? 0 : 1
