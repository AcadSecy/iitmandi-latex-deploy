// Handwriting to LaTeX: draws two formulas with the mouse, reads the LaTeX that
// comes back and puts it into the text. Then it opens a photo of the second one.
// The Institute's proxy is not part of a test copy, so the check looks at the
// form of each request as well: a JSON body with many points does not pass there.
// Takes about half a minute.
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

  const sent = []
  page.on('request', request => {
    if (request.url().endsWith('/handwriting/recognize')) {
      sent.push(request.headers()['content-type'] ?? 'none')
    }
  })
  const answers = []
  page.on('response', response => {
    if (response.url().endsWith('/handwriting/recognize')) {
      answers.push(response.status())
    }
  })
  const field = page.getByLabel('LaTeX (you can edit it)')
  const read = () => field.inputValue().catch(() => '')
  async function waitForReading() {
    const begun = Date.now()
    for (let i = 0; i < 80 && !(await read()); i++)
      await page.waitForTimeout(150)
    return [(await read()).trim(), Date.now() - begun]
  }
  let photo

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

      // The window slides in: a stroke drawn meanwhile would come out bent
      await page.waitForTimeout(600)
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
            await page.mouse.move(...at(point), { steps: 40 })
          await page.mouse.up()
        }
        left += width * 1.45
      }

      // A pause in the drawing can bring an answer for the first signs only
      let [latex, ms] = await waitForReading()
      for (let i = 0; i < 40 && !wanted.test(latex); i++) {
        await page.waitForTimeout(150)
        latex = (await read()).trim()
      }
      await shot(page, `handwriting ${formula}`)
      check(`${formula} is read`, wanted.test(latex), `${latex} after ${ms} ms`)
      photo = await page.locator('canvas.handwriting-canvas').screenshot()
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

  await step(page, 'photo of a formula', async () => {
    await page
      .getByRole('button', { name: 'Handwriting to LaTeX' })
      .first()
      .click()
    // The radio button itself is hidden behind its label
    await page.locator('label[for=handwriting-mode-photo]').click()
    await page.locator('.modal input[type=file]').setInputFiles({
      name: 'formula.png',
      mimeType: 'image/png',
      buffer: photo,
    })
    const [latex, ms] = await waitForReading()
    await shot(page, 'handwriting photo')
    check(
      'the photo is read',
      FORMULAS.at(-1)[1].test(latex),
      `${latex} after ${ms} ms`
    )
  })

  check(
    'the ink goes as a file, which the proxy takes',
    sent.length >= 3 && sent.every(type => /^multipart\/form-data/.test(type)),
    sent.map(type => type.split(';')[0]).join(', ')
  )
  check(
    'each request is answered',
    answers.length >= 3 && answers.every(status => status === 200),
    answers.join(', ')
  )
})
