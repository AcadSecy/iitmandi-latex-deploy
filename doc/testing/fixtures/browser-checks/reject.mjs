// Two people press "Reject change" on the same suggested deletion, at the same
// moment or shortly after each other. The word has to come back once, not
// twice, for both. Takes about 40 seconds.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... CHECK_INVITED=... node reject.mjs <base> <outdir>
import {
  check,
  invite,
  newProject,
  open,
  run,
  shot,
  step,
  text,
} from './lib.mjs'

// a word to delete, and how many milliseconds the second click comes later
const ROUNDS = [
  ['alphaone', 0],
  ['bravotwo', 0],
  ['charlie3', 60],
  ['deltafour', 150],
  ['echofive', 300],
  ['foxsix', 500],
]
const count = (all, word) => all.split(word).length - 1

// Presses the button after a wait. The clock runs in the page, so that the two
// clicks are as far apart as they should be.
const press = (page, word, wait) =>
  page.evaluate(
    ([word, wait]) =>
      new Promise(resolve =>
        setTimeout(() => {
          const button = [...document.querySelectorAll('.review-panel-entry')]
            .filter(entry => entry.textContent.includes(word))
            .flatMap(entry => [...entry.querySelectorAll('button')])
            .find(b =>
              /reject change/i.test(
                b.getAttribute('aria-label') || b.textContent
              )
            )
          button?.click()
          resolve(Boolean(button))
        }, wait)
      ),
    [word, wait]
  )

await run({ accounts: ['owner', 'invited'] }, async ({ owner, invited }) => {
  const id = await newProject(owner, 'reject')
  await invite(owner, invited, id)
  const [a, b] = [owner.page, invited.page]
  await Promise.all([open(a, id), open(b, id)])

  const lines = ROUNDS.map(([word]) => `% Word ${word} here.\n`).join('')
  await a.evaluate(lines => {
    const { view } = document.querySelector('.cm-content').cmView
    const from = view.state.doc.toString().indexOf('% Language setting')
    view.dispatch({ changes: { from, insert: lines }, userEvent: 'input' })
  }, lines)
  await a.waitForTimeout(1500)
  await step(a, 'reviewing mode', async () => {
    await a
      .getByRole('button', { name: /^editing/i })
      .first()
      .click()
    await a.getByRole('menuitem', { name: /Reviewing/ }).click()
    await a
      .getByRole('button', { name: /^reviewing/i })
      .first()
      .waitFor()
    // The button changes before the mode has come back from the server. What is
    // deleted in that moment is not suggested, it is just deleted.
    await a.waitForTimeout(1200)
  })

  for (const [n, [word, wait]] of ROUNDS.entries()) {
    await step(a, `reject ${word}`, async () => {
      await a.evaluate(word => {
        const { view } = document.querySelector('.cm-content').cmView
        const from = view.state.doc.toString().indexOf(word)
        view.focus()
        view.dispatch({
          changes: { from, to: from + word.length },
          userEvent: 'delete',
        })
      }, word)
      for (let i = 0; i < 50 && (await text(b)).includes(word); i++)
        await b.waitForTimeout(100)
      for (const page of [a, b]) {
        if (!(await page.locator('#review-panel-tabs').isVisible()))
          await page
            .getByRole('tab', { name: /review/i })
            .first()
            .click()
        const entry = page.locator('.review-panel-entry', { hasText: word })
        const button = entry
          .getByRole('button', { name: 'Reject change' })
          .first()
        await button.waitFor({ state: 'attached' })
      }
      if (n === 0) await shot(b, 'reject-before')
      await a.waitForTimeout(500)
      const pressed = await Promise.all([
        press(a, word, 0),
        press(b, word, wait),
      ])
      const sentAt = Date.now()
      if (pressed.some(Boolean)) {
        await Promise.all(
          [a, b].map(page =>
            page
              .locator('.review-panel-entry', { hasText: word })
              .first()
              .waitFor({ state: 'detached', timeout: 5000 })
              .catch(() => {})
          )
        )
      }
      await a.waitForTimeout(Math.max(800, 2200 - (Date.now() - sentAt)))
      const times = [count(await text(a), word), count(await text(b), word)]
      check(
        `${word}, rejected ${wait} ms apart: the word is back once`,
        times.join() === '1,1',
        `there ${times.join(' and ')} times, button found: ${pressed.join(' and ')}`
      )
    })
  }
  check('both see the same text', (await text(a)) === (await text(b)))
  await shot(a, 'reject-after')
})
