// "Get a new link" in the Share dialog: the old view link stops, whoever came
// in with it loses the project at once, and a person invited by address keeps
// it. Three people have the project open. Takes about half a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... CHECK_SECOND=... CHECK_INVITED=... node share.mjs <base> <outdir>
import {
  api,
  check,
  invite,
  newProject,
  open,
  run,
  shot,
  step,
} from './lib.mjs'

await run({ accounts: ['owner', 'second', 'invited'] }, async people => {
  const { owner, second: viewer, invited } = people
  const id = await newProject(owner, 'share link')
  await invite(owner, invited, id)
  const shared = await api(owner, 'POST', `/project/${id}/settings/admin`, {
    publicAccessLevel: 'tokenBased',
  })
  if (shared.status !== 204)
    throw new Error(`could not turn sharing on: ${shared.status}`)

  const viewLink = async () =>
    (await api(owner, 'GET', `/project/${id}/tokens`)).body?.readOnly
  const follow = async link =>
    (
      await api(viewer, 'POST', `/read/${link}/grant`, {
        confirmedByUser: true,
      })
    ).status
  const viewerGets = async () =>
    (await api(viewer, 'GET', `/project/${id}`)).status
  const canWrite = person =>
    person.page.evaluate(() => {
      const content = document.querySelector('.cm-content')
      return content.isContentEditable && !content.cmView.view.state.readOnly
    })

  const old = await viewLink()
  const first = [await follow(old), await viewerGets()]
  check('the old link opens the project', first.join() === '200,200', first)
  await Promise.all(
    [viewer, invited, owner].map(person => open(person.page, id))
  )
  const rights = [await canWrite(viewer), await canWrite(invited)]
  check(
    'the viewer cannot write, the invited person can',
    !rights[0] && rights[1],
    rights
  )

  await step(owner.page, 'get a new link', async () => {
    const page = owner.page
    await page.getByRole('button', { name: 'Share' }).first().click()
    await page.getByRole('button', { name: 'Get a new link' }).click()
    await shot(page, 'share-ask')
    const sure = page.locator('.share-link-renew-buttons')
    await sure.getByRole('button', { name: 'Get a new link' }).click()
    await page
      .getByText('This is the new link. The old one no longer works.')
      .first()
      .waitFor()
    await shot(page, 'share-done')
  })
  const fresh = await viewLink()
  check('there is a new link', fresh && fresh !== old)

  // The editor says that the person was removed. Five seconds later it goes
  // to the project list by itself.
  const told = viewer.page
    .getByText('You have been removed from this project')
    .first()
  const inside = () => viewer.page.url().includes(id)
  let seen = false
  for (let i = 0; i < 75 && inside() && !seen; i++) {
    seen = await told.isVisible().catch(() => false)
    if (!seen) await viewer.page.waitForTimeout(200)
  }
  await shot(viewer.page, 'share-viewer')
  check(
    'the open session of the viewer ended',
    seen || !inside(),
    seen ? 'the editor says so' : viewer.page.url()
  )
  const refused = await viewerGets()
  check(
    'the viewer has no access any more',
    [302, 403, 404].includes(refused),
    refused
  )
  const dead = await follow(old)
  check('the old link is dead', dead === 404, dead)
  check(
    'the invited person still has the project open and can write',
    invited.page.url().includes(id) && (await canWrite(invited))
  )

  const again = await follow(fresh)
  check('the new link opens the project', again === 200, again)
  await open(viewer.page, id)
  check('the new link gives view access only', !(await canWrite(viewer)))
})
