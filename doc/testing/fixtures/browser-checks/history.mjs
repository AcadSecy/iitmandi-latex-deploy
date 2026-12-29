// History in the browser, as a person uses it: label a version, take one file
// back to it (Hindi text), undo that, bring back a deleted file and an old
// picture, take the whole project back and undo it. Every result is compared
// byte for byte with the project's ZIP of that time. Takes about 1.5 minutes.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node history.mjs <base> <outdir>
import fs from 'node:fs'
import { execFileSync } from 'node:child_process'
import {
  api,
  base,
  check,
  newProject,
  open,
  output,
  run,
  shot,
  step,
  until,
} from './lib.mjs'
import { live } from './write-requests.mjs'

const LABEL = 'पहला मसौदा, first draft'
const FIRST = 'यह पहला पाठ है: गाँव की नदी, ₹१२,३४५ और क्षेत्रफल।'
const SECOND = 'यह दूसरा पाठ है: शहर की सड़क।'
const HASHES = `
import hashlib, json, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
print(json.dumps({n: hashlib.sha256(z.read(n)).hexdigest()[:12] for n in sorted(z.namelist()) if not n.endswith('/')}))
`

await run({ accounts: ['owner'] }, async ({ owner }) => {
  const { page } = owner
  const id = await newProject(owner, 'history')
  let zips = 0
  const files = async (url = `/project/${id}/download/zip`) => {
    const file = output(`${++zips}.zip`)
    const answer = await owner.context.request.get(base + url)
    if (!answer.ok())
      throw new Error(`download failed: ${answer.status()} ${url}`)
    fs.writeFileSync(file, await answer.body())
    return JSON.parse(
      execFileSync('python3', ['-I', '-c', HASHES, file]).toString()
    )
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const differ = (a, b) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter(n => a[n] !== b[n])
      .join(', ') || 'nothing'
  const fileId = name =>
    page
      .locator('[data-file-id]', { hasText: name })
      .first()
      .getAttribute('data-file-id')
  const replace = async (from, to) => {
    await page.evaluate(
      ([from, to]) => {
        const { view } = document.querySelector('.cm-content').cmView
        const at = view.state.doc.toString().indexOf(from)
        if (at === -1) throw new Error(`text not found in editor: ${from}`)
        view.dispatch({
          changes: { from: at, to: at + from.length, insert: to },
          userEvent: 'input',
        })
      },
      [from, to]
    )
    // Everything after this compares what the server has. A restored file is a
    // new one with the old name, so its id is asked for each time.
    const main = await fileId('main.tex')
    for (let i = 0; i < 40; i++) {
      await page.waitForTimeout(500)
      const saved = await owner.context.request.get(
        `${base}/Project/${id}/doc/${main}/download`
      )
      if (saved.ok() && (await saved.text()).includes(to)) return
    }
    throw new Error('the text was not saved')
  }
  const history = async () => {
    await page
      .getByRole('button', { name: 'History', exact: true })
      .locator('visible=true')
      .first()
      .click()
    await page.locator('[data-testid="history-version"]').first().waitFor()
    await page.waitForTimeout(1200)
  }
  const version = text =>
    page
      .locator('[data-testid="history-version"]', text && { hasText: text })
      .first()
  const actions = async (entry, name) => {
    await entry.getByRole('button', { name: 'More actions' }).click()
    await page.getByRole('menuitem', { name }).click()
  }
  const pick = async (entry, file) => {
    await entry
      .locator('[data-testid="history-version-details"]')
      .click({ position: { x: 20, y: 12 } })
    await entry
      .locator(
        '[data-testid="history-version-details"].history-version-selected'
      )
      .waitFor()
    const item = page
      .locator('.history-file-tree [role="treeitem"], [role="treeitem"]')
      .locator('visible=true')
      .filter({ hasText: file })
      .first()
    await item.waitFor()
    await item.click()
    await item.and(page.locator('[aria-selected="true"]')).waitFor()
    await page
      .getByRole('button', { name: /^Restore (this version|file)$/ })
      .first()
      .waitFor()
  }
  const confirm = async name => {
    const button = page
      .locator('.modal')
      .getByRole('button', { name: 'Restore', exact: true })
    await button.waitFor()
    await shot(page, name)
    await button.click()
    // The editor comes back by itself when the restore is done
    await page
      .locator('[data-testid="history-version"]')
      .first()
      .waitFor({ state: 'detached', timeout: 25000 })
  }

  await open(page, id)
  await replace('Your abstract.', FIRST)
  const first = await files()

  await step(page, 'label', async () => {
    await history()
    await actions(version(), 'Label this version')
    await page.getByLabel('New label name').fill(LABEL)
    await shot(page, 'history 1 label')
    await page
      .locator('.modal')
      .getByRole('button', { name: 'Add label' })
      .click()
    await version(LABEL).waitFor()
    await shot(page, 'history 2 labelled')
    check('the version has its label', true)
    const label = (await api(owner, 'GET', `/project/${id}/labels`)).body.find(
      l => l.comment === LABEL
    )
    const old = await files(`/project/${id}/version/${label.version}/zip`)
    check(
      'the ZIP of the labelled version is the project of that time',
      same(old, first),
      differ(old, first)
    )
  })

  // What happens to a thesis in a bad week
  await open(page, id)
  await replace(FIRST, SECOND)
  const { body: list } = await api(owner, 'GET', `/project/${id}/entities`)
  const bib = await fileId('sample.bib')
  const gone = await api(owner, 'DELETE', `/project/${id}/doc/${bib}`)
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  )
  const rootFolder = (await live(page, id)).project.rootFolder[0]._id
  const upload = await owner.context.request.post(
    `${base}/project/${id}/upload?folder_id=${rootFolder}`,
    {
      headers: { 'x-csrf-token': owner.csrf },
      multipart: {
        name: 'iitmandi-logo.jpg',
        qqfile: {
          name: 'iitmandi-logo.jpg',
          mimeType: 'image/png',
          buffer: png,
        },
      },
    }
  )
  await api(owner, 'POST', `/project/${id}/doc`, {
    name: 'later.tex',
    parent_folder_id: rootFolder,
  })
  await page.waitForTimeout(1500)
  const second = await files()
  check(
    'text changed, a file deleted, a picture replaced, a file added',
    differ(first, second).split(', ').length === 4,
    `${gone.status} ${upload.status()} ${differ(first, second)} of ${list.entities.length}`
  )

  await step(page, 'one file', async () => {
    await history()
    await shot(page, 'history 3 list')
    await pick(version(LABEL), 'main.tex')
    await shot(page, 'history 4 old text')
    await page.getByRole('button', { name: 'Restore this version' }).click()
    await confirm('history 5 restore file')
    const now = await files()
    const restored = await until(
      page,
      t =>
        document
          .querySelector('.cm-content')
          ?.cmView?.view?.state.doc.toString()
          .includes(t),
      FIRST,
      10000
    )
      .then(() => true)
      .catch(() => false)
    await shot(page, 'history 6 file restored')
    check(
      'one file: main.tex is as labelled, the rest stays',
      now['main.tex'] === first['main.tex'] &&
        differ(now, second) === 'main.tex',
      `changed: ${differ(now, second)}`
    )
    check('one file: the Hindi text is in the editor', restored)
  })

  await step(page, 'undo one file', async () => {
    await history()
    await page
      .locator('[data-testid="history-version"]')
      .first()
      .filter({ hasText: 'Restored main.tex from:' })
      .waitFor()
    await shot(page, 'history 7 after the restore')
    await pick(
      page.locator('[data-testid="history-version"]').nth(1),
      'main.tex'
    )
    await page.getByRole('button', { name: 'Restore this version' }).click()
    await confirm('history 8 undo')
    const back = await files()
    check(
      'undo: the text from before the restore is back',
      same(back, second),
      differ(back, second)
    )
  })

  for (const [what, file] of [
    ['a deleted file', 'sample.bib'],
    ['an old picture', 'iitmandi-logo.jpg'],
  ]) {
    await step(page, what, async () => {
      await history()
      await pick(version(LABEL), file)
      await shot(page, `history 9 ${what}`)
      const restore = page.getByRole('button', {
        name: /^Restore (this version|file)$/,
      })
      const hasDialog =
        (await restore.innerText()).trim() === 'Restore this version'
      await restore.click()
      if (hasDialog) await confirm(`history 9 ${what} confirm`)
      else {
        await page
          .locator('[data-testid="history-version"]')
          .first()
          .waitFor({ state: 'detached', timeout: 25000 })
      }
      const now = await files()
      check(
        `${what} is back as it was`,
        now[file] === first[file],
        `${now[file]} ${first[file]}, all: ${Object.keys(now).join(' ')}`
      )
    })
  }

  await open(page, id)
  await page.getByRole('treeitem', { name: 'main.tex' }).first().click()
  await until(
    page,
    t =>
      document
        .querySelector('.cm-content')
        ?.cmView?.view?.state.doc.toString()
        .includes(t),
    SECOND
  )
  await replace(SECOND, `${SECOND} तीसरी बार।`)
  const third = await files()
  await step(page, 'whole project', async () => {
    await history()
    await actions(version(LABEL), 'Restore project to this version')
    await confirm('history 10 restore project')
    await shot(page, 'history 11 project restored')
    const now = await files()
    check(
      'whole project: every file is as labelled, nothing more',
      same(now, first),
      differ(now, first)
    )
    await history()
    await page
      .locator('[data-testid="history-version"]')
      .first()
      .filter({ hasText: 'Restored project from' })
      .waitFor()
    await shot(page, 'history 12 list')
    await actions(
      page.locator('[data-testid="history-version"]').nth(1),
      'Restore project to this version'
    )
    await confirm('history 13 undo project')
    const back = await files()
    check(
      'undo: the project from before is back',
      same(back, third),
      differ(back, third)
    )
  })

  await step(page, 'a change just typed', async () => {
    const words = 'Typed a moment ago.'
    await open(page, id)
    await page.getByRole('treeitem', { name: 'main.tex' }).first().click()
    await until(
      page,
      t =>
        document
          .querySelector('.cm-content')
          ?.cmView?.view?.state.doc.toString()
          .includes(t),
      'तीसरी बार।'
    )
    await page.evaluate(after => {
      const { view } = document.querySelector('.cm-content').cmView
      const at = view.state.doc.toString().indexOf(after)
      view.focus()
      view.dispatch({ selection: { anchor: at + after.length } })
    }, 'तीसरी बार।')
    await page.keyboard.type(` ${words}`, { delay: 10 })
    await history()
    await until(
      page,
      words =>
        [...document.querySelectorAll('.doc-container .cm-content')].some(
          content => content.cmView?.view.state.doc.toString().includes(words)
        ),
      words
    )
    check('History opened at once has the words that were just typed', true)
  })
})
