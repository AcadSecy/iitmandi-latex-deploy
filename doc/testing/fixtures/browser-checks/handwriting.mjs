// Handwriting to LaTeX: draws two formulas with the mouse, reads the LaTeX that
// comes back and puts it into the text. Takes about half a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node handwriting.mjs <base> <outdir>
import { check, newProject, open, run, shot, step, text } from './lib.mjs'

// The strokes of each sign, in a box that is 1 wide and 1 high
const SIGNS = {
  x: [
    [
      [0, 0],
      [1, 1],
    ],
    [
      [1, 0],
      [0, 1],
    ],
  ],
  y: [
    [
      [0, 0.1],
      [0.45, 0.55],
    ],
    [
      [1, 0.1],
      [0.1, 1.25],
    ],
  ],
  '+': [
    [
      [0.5, 0.1],
      [0.5, 0.9],
    ],
    [
      [0.1, 0.5],
      [0.9, 0.5],
    ],
  ],
  '=': [
    [
      [0.1, 0.35],
      [0.9, 0.35],
    ],
    [
      [0.1, 0.65],
      [0.9, 0.65],
    ],
  ],
  1: [
    [
      [0.5, 0],
      [0.5, 1],
    ],
  ],
  2: [
    [
      [0.1, 0.2],
      [0.3, 0],
      [0.7, 0],
      [0.9, 0.25],
      [0.5, 0.65],
      [0.1, 1],
      [0.95, 1],
    ],
  ],
  7: [
    [
      [0.1, 0],
      [0.9, 0],
      [0.4, 1],
    ],
  ],
}
// The x in the second one is drawn as high as the 7, so a capital X is right too
const FORMULAS = [
  ['x+1=2', /x\s*\+\s*1\s*=\s*2/],
  ['y=x+7', /y\s*=\s*x\s*\+\s*7/i],
]

await run({ accounts: ['owner'] }, async ({ owner }) => {
  const { page } = owner
  await open(page, await newProject(owner, 'handwriting'))

  for (const [formula, wanted] of FORMULAS) {
    await step(page, `handwriting ${formula}`, async () => {
      await page.evaluate(() => {
        const { view } = document.querySelector('.cm-content').cmView
        const anchor = view.state.doc.toString().indexOf('Your abstract.')
        view.dispatch({ selection: { anchor } })
        view.focus()
      })
      await page
        .getByRole('button', { name: 'Handwriting to LaTeX' })
        .first()
        .click()

      const box = await page.locator('canvas.handwriting-canvas').boundingBox()
      const height = Math.min(box.height * 0.42, 90)
      const width = height * 0.75
      const top = box.y + box.height * 0.28
      let left = box.x + 40
      for (const sign of formula) {
        const at = ([x, y]) => [left + x * width, top + y * height]
        for (const [start, ...rest] of SIGNS[sign]) {
          await page.mouse.move(...at(start))
          await page.mouse.down()
          for (const point of rest)
            await page.mouse.move(...at(point), { steps: 8 })
          await page.mouse.up()
        }
        left += width * 1.45
      }

      const field = page.getByLabel('LaTeX (you can edit it)')
      const read = () => field.inputValue().catch(() => '')
      const begun = Date.now()
      for (let i = 0; i < 80 && !(await read()); i++)
        await page.waitForTimeout(150)
      const latex = (await read()).trim()
      await shot(page, `handwriting ${formula}`)
      check(
        `${formula} is read`,
        wanted.test(latex),
        `${latex} after ${Date.now() - begun} ms`
      )
      await page
        .locator('.modal')
        .getByRole('button', { name: /^insert/i })
        .first()
        .click()
      await page.waitForTimeout(600)
      check(
        `${formula} is put into the text`,
        latex && (await text(page)).includes(latex)
      )
    })
  }
})
