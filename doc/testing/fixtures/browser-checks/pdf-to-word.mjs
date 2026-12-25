// PDF to Word: an article, a letter in English and Hindi and a scan become Word
// files, and a PDF with a password is refused. Takes about a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... CHECK_SECOND=... node pdf-to-word.mjs <base> <outdir> <fixtures>
import fs from 'node:fs'
import { base, check, fixture, output, run, shot, step } from './lib.mjs'

// The app converts one file at a time for each person, and two in all. So two
// people work side by side, each with one file after the other.
const FILES = {
  owner: ['article', 'scanned'],
  second: ['letter', 'protected'],
}
const files = Object.values(FILES).flat()

await run(
  { accounts: ['owner', 'second'], files: files.map(f => `${f}.pdf`) },
  async people => {
    const convert = async (page, file) => {
      await page.goto(`${base}/project`)
      await page
        .getByRole('button', { name: /new project/i })
        .first()
        .click()
      await page.getByRole('menuitem', { name: 'PDF to Word' }).click()
      const dialog = page.locator('.modal')
      await dialog
        .locator('input[type=file]')
        .first()
        .setInputFiles(fixture(`${file}.pdf`))
      const begun = Date.now()
      await dialog.getByRole('button', { name: /^convert/i }).click()
      const link = page
        .getByRole('link', { name: 'Download Word file' })
        .or(page.getByRole('button', { name: 'Download Word file' }))
      const refusal = dialog.locator('.notification-type-error, [role=alert]')
      await link.or(refusal).first().waitFor({ timeout: 65000 })
      const took = `${Date.now() - begun} ms`
      await shot(page, `pdf to word ${file}`)

      const ready = (await link.count()) > 0
      if (file === 'protected') {
        const reason = ready
          ? 'a Word file came out'
          : await refusal.first().innerText()
        const right = !ready && /password/i.test(reason)
        check(
          'PDF to Word: protected is refused because of its password',
          right,
          reason
        )
        return
      }
      let bytes = Buffer.alloc(0)
      if (ready) {
        const [word] = await Promise.all([
          page.waitForEvent('download'),
          link.first().click(),
        ])
        await word.saveAs(output(`${file}.docx`))
        bytes = fs.readFileSync(output(`${file}.docx`))
      }
      const said = await page.locator('.modal-body').innerText()
      check(
        `PDF to Word: ${file} becomes a Word file`,
        bytes.subarray(0, 2).toString('latin1') === 'PK',
        `${took}, ${bytes.length} bytes, ${said}`
      )
    }

    await Promise.all(
      Object.entries(FILES).map(async ([name, list]) => {
        const { page } = people[name]
        for (const file of list) {
          await step(page, `PDF to Word: ${file}`, () => convert(page, file))
        }
      })
    )
  }
)
