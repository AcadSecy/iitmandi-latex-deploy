// Hindi typed through an input method, in Code and in Visual: a word goes in
// once, one undo takes it back, and typing after a slash is not disturbed by
// the menu. A reload shows that it was saved. Uses CDP for the input method,
// so it runs in Chromium only. Takes about 40 seconds.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node hindi.mjs <base> <outdir>
import { check, newProject, open, run, shot, step, text } from './lib.mjs'

const count = (all, word) => all.split(word).length - 1
const CDP = 'uses CDP for the input method'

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
      await page
        .locator('.toggle-switch-label:visible', { hasText: mode })
        .click()
      await page.waitForTimeout(900)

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
})
