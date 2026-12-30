// Log out in one window while the editor is open in others. Each of them has to
// stop at once and go to the login page, and nothing typed after the logout is
// saved. The same person's other browser goes on. Takes about half a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node logout.mjs <base> <outdir>
import {
  api,
  base,
  check,
  newProject,
  open,
  run,
  shot,
  signIn,
  step,
  text,
} from './lib.mjs'

const ENDED = 'Your session in this editor has ended'

async function type(page, words) {
  await page.evaluate(() => {
    const { view } = document.querySelector('.cm-content').cmView
    const anchor = view.state.doc.toString().indexOf('Your abstract.')
    view.dispatch({ selection: { anchor } })
    view.focus()
  })
  await page.keyboard.type(words)
}

await run({ accounts: ['owner'] }, async ({ owner }, browser) => {
  const id = await newProject(owner, 'logout')
  await open(owner.page, id)
  const saved = async words => {
    // The other browser shows what the server has
    for (let i = 0; i < 30; i++) {
      if ((await text(owner.page)).includes(words)) return true
      await owner.page.waitForTimeout(200)
    }
    return false
  }

  await step(owner.page, 'log out in another window', async () => {
    // The same account in a second browser, with two windows
    const second = await signIn(browser, 'owner')
    const editor = second.page
    await open(editor, id)
    await type(editor, 'before-the-logout ')
    check('text typed before the logout is saved', await saved('before-the-'))

    // A window that is kept from leaving the editor, to see that the server
    // itself takes nothing more from it
    const held = await second.context.newPage()
    await held.route(/\/login/, route => route.fulfill({ status: 204 }))
    await open(held, id)

    const other = await second.context.newPage()
    await other.goto(`${base}/project`)
    const answer = await api(second, 'POST', '/logout', {})
    const begun = Date.now()
    check('the logout is accepted', answer.status === 200, answer.status)

    // Not /login alone, which can sign in again by itself
    const left = await editor
      .waitForURL(/\/login\?signed_out=1$/, { timeout: 5000 })
      .then(() => true)
      .catch(() => false)
    check(
      'the open editor goes to the login page and stays there',
      left,
      `${editor.url()} after ${Date.now() - begun} ms`
    )
    // The project list, open in a third window
    const listLeft = await other
      .waitForURL(/\/login\?signed_out=1$/, { timeout: 5000 })
      .then(() => true)
      .catch(() => false)
    check('the project list goes to the login page too', listLeft, other.url())
    const shown = await held
      .getByText(ENDED)
      .first()
      .waitFor({ timeout: 5000 })
      .then(() => true)
      .catch(() => false)
    check('an editor that cannot leave says that the session has ended', shown)
    await shot(held, 'logout an editor that cannot leave')

    // Past the notice, as somebody would who does not care about it
    await type(held, 'after-the-logout ').catch(() => {})
    check(
      'text typed after the logout is not saved',
      !(await saved('after-the-'))
    )

    await other.goto(`${base}/project/${id}`)
    check(
      'opening the project again asks for a login',
      new URL(other.url()).pathname === '/login',
      new URL(other.url()).pathname
    )
    await second.context.close()
  })

  await step(owner.page, 'log out one other browser', async () => {
    const away = await signIn(browser, 'owner')
    await owner.page.goto(`${base}/user/sessions`)
    const row = owner.page.locator('form[action="/user/sessions/end"] button')
    check('the page of logins lists the other browser', (await row.count()) > 0)
    await shot(owner.page, 'logout list of logins')
    // each login has its own answer: wait for all of them, not for the first
    const others = await row.count()
    for (const button of await row.all()) await button.click()
    for (let i = 0; i < others; i++) {
      await owner.page.getByText('Logged out').nth(i).waitFor()
    }
    const { status } = await api(away, 'GET', '/user/personal_info')
    check('the other browser is logged out', status === 401, status)
    await away.context.close()
    await open(owner.page, id)
  })

  await step(owner.page, 'the other browser goes on', async () => {
    check(
      'the same person stays logged in elsewhere',
      !(await owner.page.getByText(ENDED).count())
    )
    await type(owner.page, 'still-here ')
    const third = await signIn(browser, 'owner')
    await open(third.page, id)
    check(
      'and can go on writing',
      (await text(third.page)).includes('still-here')
    )
    await third.context.close()
  })
})
