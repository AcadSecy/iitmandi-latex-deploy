// What one person does while the other is in the same project: stops a compile,
// takes back a file that is open on the other screen, and deletes the project
// while files are uploaded. usage: see README.md
import {
  api,
  base,
  check,
  forgetProject,
  invite,
  newProject,
  open,
  run,
  shot,
  step,
  text,
  until,
} from './lib.mjs'
import { live } from './write-requests.mjs'

const FIRST = 'This is the first version.'
const SECOND = 'This is the second version.'
const paper = words =>
  `\\documentclass{article}\n\\begin{document}\n${words}\n\\end{document}\n`
const ENDLESS =
  '\\documentclass{article}\n\\begin{document}\n\\loop\\iftrue\\repeat\n\\end{document}\n'
const SHORT =
  '\\documentclass{article}\n\\begin{document}\nIt goes on.\n\\end{document}\n'

const replace = (page, insert) =>
  page.evaluate(insert => {
    const { view } = document.querySelector('.cm-content').cmView
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert },
      userEvent: 'input',
    })
  }, insert)
const has = (page, words, timeout) =>
  until(
    page,
    words =>
      document
        .querySelector('.cm-content')
        ?.cmView?.view?.state.doc.toString()
        .includes(words) ?? false,
    words,
    timeout
  )
const button = (page, name) =>
  page.getByRole('button', { name, exact: true }).first()

await run({ accounts: ['owner', 'invited'] }, async ({ owner, invited }) => {
  const [a, b] = [owner.page, invited.page]

  await step(a, 'stop a compile', async () => {
    const id = await newProject(owner, 'stop a compile')
    await open(a, id)
    await button(a, 'Recompile').waitFor({ timeout: 60000 })
    await replace(a, ENDLESS)
    await a.waitForTimeout(1500)
    const compile = response =>
      new URL(response.url()).pathname === `/project/${id}/compile`
    const stopped = a.waitForResponse(compile, { timeout: 60000 })
    await button(a, 'Recompile').click()
    await a.waitForTimeout(5000)
    const start = Date.now()
    await button(a, 'Toggle compile options menu').click()
    await a.getByRole('menuitem', { name: 'Stop compilation' }).click()
    const { status } = await (await stopped).json()
    const ms = Date.now() - start
    check(
      'an endless compile stops when asked',
      status === 'terminated' && ms < 15000,
      `${status} after ${ms} ms`
    )
    await button(a, 'Recompile').waitFor({ timeout: 15000 })
    await shot(a, 'together 1 stopped')

    await replace(a, SHORT)
    await a.waitForTimeout(1500)
    const again = a.waitForResponse(compile, { timeout: 60000 })
    await button(a, 'Recompile').click()
    const next = (await (await again).json()).status
    check('the next compile is not stopped', next === 'success', next)
    await shot(a, 'together 2 compiled again')
  })

  await step(b, 'a file taken back while the other has it open', async () => {
    const id = await newProject(owner, 'taken back')
    await invite(owner, invited, id)
    await open(a, id)
    await replace(a, paper(FIRST))
    await a.waitForTimeout(3000)
    const { body } = await api(owner, 'GET', `/project/${id}/updates`)
    const version = body.updates[0].toV
    await open(b, id)
    await has(b, FIRST)
    await replace(a, paper(SECOND))
    await has(b, SECOND)
    await a.waitForTimeout(2000)

    const taken = await api(owner, 'POST', `/project/${id}/revert_file`, {
      version,
      pathname: 'main.tex',
    })
    check('the owner takes back main.tex', taken.status === 200, taken.status)
    await has(b, FIRST, 20000)
    check('the other person sees the old text without a reload', true)
    await b.waitForTimeout(1500)
    await shot(b, 'together 3 the other screen')

    await b.locator('.cm-content').first().click()
    await b.evaluate(words => {
      const { view } = document.querySelector('.cm-content').cmView
      const from = view.state.doc.toString().indexOf(words) + words.length
      view.dispatch({
        changes: { from, insert: ' And more.' },
        userEvent: 'input',
      })
    }, FIRST)
    await b.waitForTimeout(3000)
    await open(a, id)
    const now = await text(a)
    check(
      'what the other person writes then is kept',
      now.includes(`${FIRST} And more.`) && !now.includes(SECOND),
      now
    )
    const compiled = await api(owner, 'POST', `/project/${id}/compile`, {
      check: 'silent',
      draft: false,
      incrementalCompilesEnabled: true,
      stopOnFirstError: false,
    })
    check(
      'main.tex is still the main document',
      compiled.body?.status === 'success',
      compiled.body?.status
    )
  })

  await step(a, 'deleted while files are uploaded', async () => {
    const used = async query =>
      (await api(owner, 'GET', `/user/storage${query}`)).body?.usedBytes
    const before = await used('?fresh=true')
    const id = await newProject(owner, 'deleted during uploads')
    await open(a, id)
    const root = (await live(a, id)).project.rootFolder[0]._id
    const upload = number =>
      owner.context.request
        .post(`${base}/project/${id}/upload?folder_id=${root}`, {
          headers: { 'x-csrf-token': owner.csrf },
          multipart: {
            name: `data-${number}.bin`,
            type: 'application/octet-stream',
            qqfile: {
              name: `data-${number}.bin`,
              mimeType: 'application/octet-stream',
              buffer: Buffer.alloc(4 * 1024 * 1024, number + 1),
            },
          },
        })
        .then(response => response.status())
    const uploads = [0, 1, 2, 3, 4, 5].map(upload)
    await Promise.race(uploads)
    const deleted = await api(owner, 'DELETE', `/project/${id}`)
    const statuses = await Promise.all(uploads)
    check('the project is deleted', deleted.status === 200, deleted.status)
    if (deleted.status === 200) forgetProject(id)
    check(
      'the first upload went in and every other one has an answer',
      statuses.some(status => status === 200) &&
        statuses.every(status => status !== 502 && status !== 504),
      statuses.join(' ')
    )
    const { body } = await api(owner, 'GET', '/user/projects')
    check(
      'it is not on the list any more',
      !body.projects.some(project => project._id === id)
    )
    const [kept, fresh] = [await used(''), await used('?fresh=true')]
    check(
      'the storage figure is as before',
      kept === fresh && fresh <= before,
      `before ${before}, shown ${kept}, counted ${fresh}`
    )
  })
})
