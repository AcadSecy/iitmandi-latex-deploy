// Word files as projects, and projects as Word, HTML and Markdown files. Six
// Word files are imported and compiled; one is also cancelled in the review.
// Takes about a minute.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node word.mjs <base> <outdir> <fixtures>
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import {
  api,
  base,
  check,
  fixture,
  open,
  output,
  removeLater,
  run,
  shot,
  step,
} from './lib.mjs'

// The article has two different pictures whose files have one name
const ARTICLE = 'article.docx'
const OTHERS = [
  'flowchart',
  'notice',
  'question-paper',
  'report',
  'thesis',
].map(n => `${n}.docx`)
const EXPORT_AGAIN = ['notice.docx', 'thesis.docx']
const EXPORTS = [
  ['Export as Word document (.docx)', 'docx'],
  ['Export as HTML (.html)', 'html'],
  ['Export as Markdown (.md)', 'md'],
]
const isWord = bytes => bytes.subarray(0, 2).toString('latin1') === 'PK'

// How many different pictures a project ZIP has, their names, and what the
// LaTeX says about them
const PICTURES = `
import hashlib, re, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
pics = [n for n in z.namelist() if n.lower().endswith('.png')]
tex = ''.join(z.read(n).decode() for n in z.namelist() if n.endswith('.tex'))
print(len({hashlib.sha256(z.read(n)).hexdigest() for n in pics}), pics,
      re.findall(r'includegraphics[^{]*\\{([^}]*)\\}|caption\\{([^}]*)\\}', tex))
`

await run(
  { accounts: ['owner'], files: [ARTICLE, ...OTHERS] },
  async ({ owner }) => {
    // Chooses a file and waits for the review, which it returns as text
    const convert = async (page, file) => {
      await page.goto(`${base}/project`)
      await page
        .getByRole('button', { name: /new project/i })
        .first()
        .click()
      await page
        .getByRole('menuitem', { name: 'Import Word document', exact: true })
        .click()
      await page.locator('.modal input[type=file]').setInputFiles(fixture(file))
      await page.getByRole('button', { name: 'Convert', exact: true }).click()
      await page
        .getByText('Review the imported document')
        .first()
        .waitFor({ timeout: 30000 })
      return (await page.locator('.modal-body').innerText()).replace(
        /\s+/g,
        ' '
      )
    }
    // Goes on to the project and waits until its PDF is drawn
    const create = async (page, file) => {
      await convert(page, file)
      await page.getByRole('button', { name: 'Create project' }).click()
      await page.waitForURL(/\/project\/[0-9a-f]{24}/, { timeout: 20000 })
      const id = removeLater(
        owner,
        page.url().match(/\/project\/([0-9a-f]{24})/)[1]
      )
      await page.locator('.cm-content').first().waitFor({ timeout: 20000 })
      await page
        .locator('.pdfjs-viewer canvas')
        .first()
        .waitFor({ timeout: 40000 })
      await page.waitForTimeout(800)
      return id
    }
    const download = async (id, what, file) => {
      const response = await owner.context.request.get(
        `${base}/project/${id}/download/${what}`
      )
      const bytes = await response.body()
      fs.writeFileSync(output(file), bytes)
      return { status: response.status(), bytes }
    }
    const projects = async () => {
      const { body } = await api(owner, 'GET', '/user/projects')
      return body.projects.map(project => project._id).sort()
    }

    await step(owner.page, 'Word import: cancel', async () => {
      const before = await projects()
      const review = await convert(owner.page, ARTICLE)
      await shot(owner.page, 'word-review')
      await owner.page.getByRole('button', { name: 'Cancel' }).click()
      await owner.page.waitForTimeout(700)
      const after = await projects()
      check(
        'Word import: the review counts the two pictures',
        /Pictures ?2/.test(review),
        review
      )
      check(
        'Word import: cancel makes no project',
        after.join() === before.join(),
        `${before.length} projects before, ${after.length} after`
      )
    })

    const article = async page => {
      let id
      await step(page, `Word import: ${ARTICLE}`, async () => {
        id = await create(page, ARTICLE)
        await shot(page, 'word-project')
        check(`Word import: ${ARTICLE} becomes a project with a PDF`, true, id)
        const zip = `${ARTICLE}.zip`
        await download(id, 'zip', zip)
        const found = execFileSync('python3', [
          '-I',
          '-c',
          PICTURES,
          output(zip),
        ]).toString()
        check(
          'Word import: two pictures of one name stay two',
          found.startsWith('2 '),
          found
        )
      })
      if (!id) return check('exports', false, 'there is no project to export')
      await step(page, 'exports', async () => {
        await open(page, id)
        for (const [label, type] of EXPORTS) {
          await page.locator('#project-title-options').click()
          const [file] = await Promise.all([
            page.waitForEvent('download', { timeout: 30000 }),
            page.getByRole('menuitem', { name: label }).click(),
          ])
          const name = file.suggestedFilename()
          const saved = output(`export-${type}${path.extname(name)}`)
          await file.saveAs(saved)
          const bytes = fs.readFileSync(saved)
          const start = bytes.subarray(0, 300).toString()
          check(
            `export as ${type}`,
            bytes.length > 300 &&
              start.trim() &&
              (type !== 'docx' || isWord(bytes)),
            `${name}, ${bytes.length} bytes, starts with ${JSON.stringify(start.slice(0, 40))}`
          )
        }
      })
    }

    const other = async (page, file) => {
      await step(page, `Word import: ${file}`, async () => {
        const id = await create(page, file)
        await shot(page, `word ${file}`)
        await download(id, 'zip', `${file}.zip`)
        check(`Word import: ${file} becomes a project with a PDF`, true, id)
        if (!EXPORT_AGAIN.includes(file)) return
        const { status, bytes } = await download(
          id,
          'conversion/docx',
          `again-${file}`
        )
        check(
          `${file} can be exported to Word again`,
          status === 200 && isWord(bytes),
          `${status}, ${bytes.length} bytes`
        )
      })
    }

    // Two files side by side, to keep it short. The first needs longer.
    const second = await owner.context.newPage()
    const [flowchart, ...rest] = OTHERS
    await Promise.all([
      article(owner.page).then(() => other(owner.page, flowchart)),
      rest.reduce(
        (earlier, file) => earlier.then(() => other(second, file)),
        Promise.resolve()
      ),
    ])
  }
)
