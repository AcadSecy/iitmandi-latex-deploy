// Captures screenshots for the help page (/learn) from a running server.
// Each picture is clipped to the part that matters at 1280x800, device scale 2,
// light theme. Use a throwaway demo account with a neutral email such as
// student@example.edu so no real name, email or host appears in public images.
//
// Usage:
//   HELP_BASE=http://127.0.0.1:8080 \
//   HELP_USER=student@example.edu \
//   HELP_PASSWORD=... \
//   node doc/testing/fixtures/editor-features/help-pictures.mjs <outdir>
//
// Convert the PNG files to WebP (under 700 KB total) using sharp from
// tools/branding (install it once with `cd tools/branding && npm install`):
//   node --input-type=module -e "import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { HELP_PICTURES } from './doc/testing/fixtures/editor-features/help-pictures.mjs'; const sharp = createRequire(path.resolve('tools/branding/package.json'))('sharp'); const src = process.argv[1]; const dst = 'services/web/public/img/help'; fs.mkdirSync(dst, { recursive: true }); let total = 0; for (const { name } of HELP_PICTURES) { const out = path.join(dst, name + '.webp'); const info = await sharp(path.join(src, name + '.png')).webp({ quality: 80, effort: 6 }).toFile(out); total += info.size; console.log(name, info.width + 'x' + info.height, Math.round(info.size / 1024) + ' KB') } console.log('total', Math.round(total / 1024) + ' KB'); if (total >= 700 * 1024) process.exit(1)" <outdir>

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Shared with services/web/test/unit/src/views/help.test.mjs.
// width and height are CSS display dimensions (half of the 2x PNG pixels).
// Update them after capturing on a live server if any clip size differs.
export const HELP_PICTURES = [
  { name: 'new-project-menu', width: 244, height: 351 },
  { name: 'editor-recompile-pdf', width: 1280, height: 720 },
  {
    name: 'word-import-review',
    width: 958,
    height: 573,
    setting: 'enableWordImport',
  },
  { name: 'history-restore', width: 1280, height: 569 },
  {
    name: 'bib-editor-form',
    width: 1057,
    height: 560,
    setting: 'enableBibEditor',
  },
  { name: 'recompile-menu', width: 251, height: 717 },
  { name: 'share-window', width: 640, height: 586 },
  { name: 'review-comment-suggestion', width: 1057, height: 460 },
]

const VIEWPORT = { width: 1280, height: 800 }
const DEVICE_SCALE = 2
const PROJECT_TITLE = 'Sample Report'

const MAIN_TEX = `\\documentclass{article}
\\usepackage[margin=1in]{geometry}
\\usepackage{amsmath}
\\title{Sample Lab Report}
\\author{Sample Author}
\\date{October 2026}
\\begin{document}
\\maketitle
\\begin{abstract}
This short report shows the structure of a simple document with two included sections and a bibliography.
\\end{abstract}
\\section{Overview}
The measured values agree with the simple model in Equation~\\eqref{eq:energy} and the reference~\\cite{alpha2024}.
\\begin{equation}\\label{eq:energy}
E = mc^2
\\end{equation}
\\include{chapter1}
\\include{chapter2}
\\bibliographystyle{plain}
\\bibliography{refs}
\\end{document}
`

const CHAPTER_1 = `\\section{Introduction}
This sentence is ready for review.
The measured values agree with the simple model in Equation~\\eqref{eq:energy} and the reference~\\cite{alpha2024}.
Preliminary measurements are listed below.
`

const CHAPTER_2 = `\\section{Summary}
This short section lets the Recompile menu offer Compile one chapter.
See also~\\cite{beta2023}.
`

const REFS_BIB = `@article{alpha2024,
  author  = {Author, Sample},
  title   = {Notes on Clean Document Layout},
  journal = {Journal of Examples},
  year    = {2024},
  volume  = {12},
  pages   = {1--10}
}

@book{beta2023,
  author    = {Writer, Example},
  title     = {A Short Guide to Clear Writing},
  publisher = {Example Press},
  year      = {2023}
}

@misc{gamma2022,
  author = {Student, Sample},
  title  = {Starter Reference Entry},
  year   = {2022}
}
`

// Builds a zip archive in memory with Python's standard library.
function buildZip(entries) {
  const script = `
import io, json, sys, zipfile
entries = json.loads(sys.stdin.read())
buf = io.BytesIO()
with zipfile.ZipFile(buf, 'w', zipfile.ZIP_DEFLATED) as zf:
  for name, text in entries.items():
    zf.writestr(name, text.encode('utf-8'))
sys.stdout.buffer.write(buf.getvalue())
`
  return execFileSync('python3', ['-I', '-c', script], {
    input: JSON.stringify(entries),
  })
}

function buildSampleDocx() {
  return buildZip({
    '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/>
</Types>`,
    '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`,
    'word/_rels/document.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/>
</Relationships>`,
    'word/styles.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:pPr><w:outlineLvl w:val="0"/></w:pPr>
  </w:style>
</w:styles>`,
    'word/comments.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:comment w:id="1" w:author="Sample Reviewer" w:date="2026-10-01T10:00:00Z">
    <w:p><w:r><w:t>Please verify this table value.</w:t></w:r></w:p>
  </w:comment>
</w:comments>`,
    'word/document.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:pStyle w:val="Heading1"/></w:pPr>
      <w:r><w:t>Sample Report</w:t></w:r>
    </w:p>
    <w:p>
      <w:commentRangeStart w:id="1"/>
      <w:r><w:t xml:space="preserve">This paragraph has </w:t></w:r>
      <w:del w:id="10" w:author="Sample Author" w:date="2026-10-01T09:00:00Z">
        <w:r><w:delText>old</w:delText></w:r>
      </w:del>
      <w:ins w:id="11" w:author="Sample Author" w:date="2026-10-01T09:05:00Z">
        <w:r><w:t>updated</w:t></w:r>
      </w:ins>
      <w:r><w:t xml:space="preserve"> text ready for conversion.</w:t></w:r>
      <w:commentRangeEnd w:id="1"/>
      <w:r><w:commentReference w:id="1"/></w:r>
    </w:p>
    <w:tbl>
      <w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Sample</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>Value</w:t></w:r></w:p></w:tc>
      </w:tr>
      <w:tr>
        <w:tc><w:p><w:r><w:t>Trial A</w:t></w:r></w:p></w:tc>
        <w:tc><w:p><w:r><w:t>12.5</w:t></w:r></w:p></w:tc>
      </w:tr>
    </w:tbl>
    <w:sectPr/>
  </w:body>
</w:document>`,
  })
}

function clampClip(rect, pad = 12) {
  const x = Math.max(0, Math.floor(rect.x - pad))
  const y = Math.max(0, Math.floor(rect.y - pad))
  const right = Math.min(VIEWPORT.width, Math.ceil(rect.x + rect.width + pad))
  const bottom = Math.min(
    VIEWPORT.height,
    Math.ceil(rect.y + rect.height + pad)
  )
  const width = right - x
  const height = bottom - y
  if (width <= 0 || height <= 0) {
    throw new Error(`Empty clip box: ${JSON.stringify({ rect, pad })}`)
  }
  return { x, y, width, height }
}

function unionRects(rects) {
  const valid = rects.filter(r => r && r.width > 0 && r.height > 0)
  if (valid.length === 0) {
    throw new Error('Could not measure any visible target element')
  }
  const x = Math.min(...valid.map(r => r.x))
  const y = Math.min(...valid.map(r => r.y))
  const right = Math.max(...valid.map(r => r.x + r.width))
  const bottom = Math.max(...valid.map(r => r.y + r.height))
  return { x, y, width: right - x, height: bottom - y }
}

function isPlaceholderEmail(email) {
  const lower = email.toLowerCase()
  return /@example\.(edu|com|org|net)$/.test(lower) || /\.example$/.test(lower)
}

function isLocalHost(host) {
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '[::1]' ||
    /\.example$/.test(host.toLowerCase()) ||
    /^example\.(edu|com|org|net)$/.test(host.toLowerCase())
  )
}

async function openEditor(page, base, projectId) {
  await page.goto(`${base}/project/${projectId}`)
  await page.locator('.cm-content').locator('visible=true').first().waitFor({
    timeout: 25000,
  })
  await page.waitForTimeout(2000)
}

async function ensureFileTreeTab(page) {
  const tree = page.locator('[role="tree"]').locator('visible=true').first()
  if (await tree.isVisible().catch(() => false)) return
  const tab = page
    .locator('.ide-rail')
    .getByRole('tab', { name: /file tree|files/i })
    .locator('visible=true')
    .first()
  await tab.click()
  await tree.waitFor({ timeout: 5000 })
}

async function openFile(page, name, mustContain) {
  await ensureFileTreeTab(page)
  await page
    .locator(`[role="treeitem"][aria-label="${name}"]`)
    .locator('visible=true')
    .first()
    .click()
  await page.waitForFunction(
    needle => {
      const view = document.querySelector('.cm-content')?.cmView?.view
      return Boolean(view && view.state.doc.toString().includes(needle))
    },
    mustContain,
    { timeout: 10000 }
  )
}

async function replaceDocText(page, from, to) {
  await page.evaluate(
    ([needle, replacement]) => {
      const content = document.querySelector('.cm-content')
      const view = content?.cmView?.view
      if (!view) throw new Error('CodeMirror view is not ready')
      const text = view.state.doc.toString()
      const index = text.indexOf(needle)
      if (index < 0) throw new Error(`Text not found in editor: ${needle}`)
      view.dispatch({
        changes: {
          from: index,
          to: index + needle.length,
          insert: replacement,
        },
        userEvent: 'input',
      })
    },
    [from, to]
  )
}

async function selectDocRange(page, needle) {
  await page.evaluate(target => {
    const content = document.querySelector('.cm-content')
    const view = content?.cmView?.view
    if (!view) throw new Error('CodeMirror view is not ready')
    const text = view.state.doc.toString()
    const index = text.indexOf(target)
    if (index < 0) throw new Error(`Text not found in editor: ${target}`)
    view.dispatch({
      selection: { anchor: index, head: index + target.length },
      scrollIntoView: true,
    })
    view.focus()
  }, needle)
}

async function waitUntilSaved(page, context, base, projectId, fileName, text) {
  const docId = await page
    .locator('[data-file-id]', { hasText: fileName })
    .first()
    .getAttribute('data-file-id')
  if (!docId) throw new Error(`Could not find file id for ${fileName}`)
  for (let i = 0; i < 24; i++) {
    await page.waitForTimeout(500)
    const res = await context.request.get(
      `${base}/Project/${projectId}/doc/${docId}/download`
    )
    if (res.ok() && (await res.text()).includes(text)) return
  }
  throw new Error(`Edit to ${fileName} was not saved on the server`)
}

async function setEditorLayout(page, label) {
  const toggle = page
    .locator('#layout-dropdown-btn')
    .locator('visible=true')
    .first()
  await toggle.waitFor({ timeout: 5000 })
  await toggle.click()
  await page
    .getByRole('menuitem', { name: new RegExp(`^${label}`) })
    .locator('visible=true')
    .first()
    .click()
  await page.waitForTimeout(300)
}

async function measureContentBottom(page, selectors) {
  return page.evaluate(list => {
    let bottom = 0
    for (const selector of list) {
      for (const el of document.querySelectorAll(selector)) {
        const rect = el.getBoundingClientRect()
        if (rect.width > 0 && rect.height > 0 && rect.bottom > bottom) {
          bottom = rect.bottom
        }
      }
    }
    return bottom
  }, selectors)
}

async function setEditingMode(page, targetMode) {
  const switcher = page
    .locator('#review-mode-switcher')
    .locator('visible=true')
    .first()
  await switcher.waitFor({ timeout: 5000 })
  const currentClass = (await switcher.getAttribute('class')) ?? ''
  if (currentClass.split(/\s+/).includes(targetMode)) return
  await switcher.click()
  const label = targetMode === 'reviewing' ? 'Reviewing' : 'Editing'
  await page
    .getByRole('menuitem', { name: new RegExp(`^${label}`) })
    .locator('visible=true')
    .first()
    .click()
  await page
    .locator(`#review-mode-switcher.${targetMode}`)
    .locator('visible=true')
    .first()
    .waitFor({ timeout: 5000 })
}

async function main() {
  const base = (process.env.HELP_BASE ?? '').replace(/\/+$/, '')
  const user = process.env.HELP_USER ?? ''
  const password = process.env.HELP_PASSWORD ?? ''
  const out = process.argv[2] ?? process.env.HELP_OUT ?? ''

  if (!base || !user || !password || !out) {
    console.error(
      'usage: HELP_BASE=http://... HELP_USER=... HELP_PASSWORD=... node doc/testing/fixtures/editor-features/help-pictures.mjs <outdir>'
    )
    process.exit(2)
  }

  let baseHost = ''
  try {
    baseHost = new URL(base).hostname
  } catch {
    console.error(`HELP_BASE is not a valid URL: ${base}`)
    process.exit(2)
  }

  const { chromium } = createRequire(import.meta.url)('playwright')
  fs.mkdirSync(out, { recursive: true })
  const tempDocx = path.join(out, 'sample-report.docx')
  fs.writeFileSync(tempDocx, buildSampleDocx())

  const results = []
  const byName = new Map(HELP_PICTURES.map(entry => [entry.name, entry]))
  const record = (name, ok, extra = {}) => {
    results.push({ name, ok, ...extra })
    const status = ok ? 'PASS' : 'FAIL'
    const sizeInfo = extra.width ? `${extra.width}x${extra.height}` : ''
    console.log(status, name, sizeInfo, extra.detail ?? '')
  }

  const browser = await chromium.launch()
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: DEVICE_SCALE,
    colorScheme: 'light',
  })
  context.setDefaultTimeout(15000)
  const page = await context.newPage()

  let csrf = ''
  let projectId = null
  let previousTheme = null
  let changedTheme = false

  const warnIfPersonal = async (name, locator) => {
    const text = (await locator.innerText().catch(() => '')) ?? ''
    if (
      !isPlaceholderEmail(user) &&
      text.toLowerCase().includes(user.toLowerCase())
    ) {
      console.warn(
        `WARN ${name}: visible text contains HELP_USER (${user}); use a neutral @example.edu account`
      )
    }
    if (!isLocalHost(baseHost) && text.includes(baseHost)) {
      console.warn(
        `WARN ${name}: visible text contains server host (${baseHost}); check before publishing`
      )
    }
  }

  const saveClip = async (name, clip, checkLocator) => {
    if (checkLocator) {
      await warnIfPersonal(name, checkLocator)
    }
    await page.screenshot({ path: path.join(out, `${name}.png`), clip })
    const expected = byName.get(name)
    const sizeNote =
      expected &&
      (expected.width !== clip.width || expected.height !== clip.height)
        ? `list says ${expected.width}x${expected.height}, clip is ${clip.width}x${clip.height}`
        : ''
    record(name, true, {
      width: clip.width,
      height: clip.height,
      clip,
      detail: sizeNote,
    })
  }

  const step = async (name, fn) => {
    try {
      await fn()
    } catch (error) {
      const detail = String(error).split('\n')[0]
      record(name, false, { detail })
      await page
        .screenshot({ path: path.join(out, `fail-${name}.png`) })
        .catch(() => {})
      await page.keyboard.press('Escape').catch(() => {})
    }
  }

  try {
    await page.goto(`${base}/login`)
    await page.fill('#email', user)
    await page.fill('#password', password)
    await Promise.all([
      page.waitForURL(/\/project/),
      page.click('button[type="submit"]'),
    ])

    csrf = await page
      .locator('meta[name="ol-csrfToken"]')
      .getAttribute('content')
    if (!csrf) throw new Error('Missing CSRF token after sign-in')

    const userSettingsRaw = await page
      .locator('meta[name="ol-userSettings"]')
      .getAttribute('content')
    if (userSettingsRaw) {
      const parsed = JSON.parse(userSettingsRaw)
      if (typeof parsed.overallTheme === 'string') {
        previousTheme = parsed.overallTheme
      }
    }

    if (previousTheme !== 'light-') {
      const res = await context.request.post(`${base}/user/settings`, {
        headers: { 'X-Csrf-Token': csrf },
        data: { overallTheme: 'light-' },
      })
      if (!res.ok()) {
        throw new Error(`Could not switch to light theme: HTTP ${res.status()}`)
      }
      changedTheme = true
    }

    const zipBytes = buildZip({
      'main.tex': MAIN_TEX,
      'chapter1.tex': CHAPTER_1,
      'chapter2.tex': CHAPTER_2,
      'refs.bib': REFS_BIB,
    })
    const upload = await page.evaluate(
      async ([b64, token, title]) => {
        const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
        const form = new FormData()
        form.append('name', `${title}.zip`)
        form.append('qqfile', new Blob([bytes]), `${title}.zip`)
        const res = await fetch('/project/new/upload', {
          method: 'POST',
          headers: { 'X-Csrf-Token': token },
          body: form,
        })
        return { status: res.status, body: await res.json().catch(() => null) }
      },
      [zipBytes.toString('base64'), csrf, PROJECT_TITLE]
    )
    if (upload.status !== 200 || !upload.body?.project_id) {
      throw new Error(`Sample project upload failed: HTTP ${upload.status}`)
    }
    projectId = upload.body.project_id

    // 1. New project menu (after creating our project so the toolbar shows "New project")
    await step('new-project-menu', async () => {
      await page.goto(`${base}/project`)
      const button = page
        .getByRole('button', { name: /^(New project|Create a new project)$/i })
        .locator('visible=true')
        .first()
      await button.waitFor()
      await button.click()
      const menu = page
        .locator('.dropdown-menu.show')
        .locator('visible=true')
        .filter({ hasText: 'Blank project' })
        .first()
      await menu.waitFor()
      await page.waitForTimeout(200)
      const clip = clampClip(
        unionRects([await button.boundingBox(), await menu.boundingBox()]),
        2
      )
      await saveClip('new-project-menu', clip)
      await page.keyboard.press('Escape')
    })

    // 2. Editor with Recompile and compiled PDF
    await step('editor-recompile-pdf', async () => {
      await openEditor(page, base, projectId)
      const recompile = page
        .getByRole('button', { name: 'Recompile', exact: true })
        .locator('visible=true')
        .first()
      await recompile.waitFor()
      const [response] = await Promise.all([
        page.waitForResponse(
          r => /\/compile/.test(r.url()) && r.request().method() === 'POST',
          { timeout: 90000 }
        ),
        recompile.click(),
      ])
      const body = await response.json().catch(() => null)
      if (!response.ok() || body?.status !== 'success') {
        throw new Error(
          `Compile did not succeed: ${body?.status ?? response.status()}`
        )
      }
      await page
        .locator('.pdfjs-viewer canvas')
        .locator('visible=true')
        .first()
        .waitFor({ timeout: 30000 })
      await page.waitForTimeout(1200)
      await saveClip('editor-recompile-pdf', {
        x: 0,
        y: 0,
        width: VIEWPORT.width,
        height: 720,
      })
    })

    // 3. Word import review dialog (cancels before creating a project)
    await step('word-import-review', async () => {
      await page.goto(`${base}/project`)
      const button = page
        .getByRole('button', { name: /^(New project|Create a new project)$/i })
        .locator('visible=true')
        .first()
      await button.waitFor()
      await button.click()
      const item = page
        .getByRole('menuitem', { name: 'Word document', exact: true })
        .locator('visible=true')
        .first()
      await item.waitFor({ timeout: 5000 })
      await item.click()
      await page.locator('#word-import-file').setInputFiles(tempDocx)
      await page
        .getByRole('button', { name: 'Convert', exact: true })
        .locator('visible=true')
        .first()
        .click()
      // React-Bootstrap places id="word-import-modal" directly on .modal-dialog.
      const modal = page.locator('.modal-dialog#word-import-modal').first()
      await modal
        .getByText('Review the imported document')
        .waitFor({ timeout: 45000 })
      await page.waitForTimeout(300)
      const clip = clampClip(await modal.boundingBox(), 0)
      await saveClip('word-import-review', clip)
      await modal.getByRole('button', { name: 'Cancel', exact: true }).click()
    })

    // 4. Recompile menu with Compile one chapter, Fast [draft], Recompile from scratch
    await step('recompile-menu', async () => {
      await openEditor(page, base, projectId)
      const toggle = page
        .getByRole('button', { name: 'Toggle compile options menu' })
        .locator('visible=true')
        .first()
      await toggle.waitFor()
      await toggle.click()
      const menu = page
        .locator('.dropdown-menu.show')
        .locator('visible=true')
        .filter({ hasText: 'Recompile from scratch' })
        .first()
      await menu.waitFor()
      await menu.getByText('Compile one chapter').waitFor({ timeout: 5000 })
      await page.waitForTimeout(200)
      // Clip only the menu card so no empty PDF margin or half-cut sync arrows appear.
      const clip = clampClip(await menu.boundingBox(), 2)
      await saveClip('recompile-menu', clip)
      await page.keyboard.press('Escape')
    })

    // 5. Bibliography (.bib) editor in Visual mode with one entry form open
    await step('bib-editor-form', async () => {
      await openEditor(page, base, projectId)
      await openFile(page, 'refs.bib', 'alpha2024')
      // Hide the PDF pane so the editor is wider than 600 px and renders list + form side by side.
      await setEditorLayout(page, 'Editor only')
      await page
        .locator('.toggle-switch-label')
        .locator('visible=true')
        .filter({ hasText: 'Visual' })
        .first()
        .click()
      const card = page
        .locator('.bibtex-entry-card-content')
        .locator('visible=true')
        .first()
      await card.waitFor({ timeout: 15000 })
      await card.locator('.bibtex-entry-card-title').click()
      await page
        .locator('#id-bibtex-entry-preview')
        .locator('visible=true')
        .first()
        .waitFor({ timeout: 10000 })
      await page.waitForTimeout(400)
      const editorBox = page
        .locator('.bibtex-visual-editor')
        .locator('visible=true')
        .first()
      const rect = await editorBox.boundingBox()
      if (!rect) throw new Error('Could not measure bibliography editor')
      const contentBottom = await measureContentBottom(page, [
        '.bibtex-toolbar',
        '.bibtex-entry-card',
        '#id-bibtex-entry-preview .form-group',
        '#id-bibtex-entry-preview button',
      ])
      const height = Math.min(
        rect.height,
        Math.max(440, Math.ceil(contentBottom - rect.y + 20))
      )
      const clip = clampClip({ ...rect, height }, 0)
      await saveClip('bib-editor-form', clip)
      await page
        .locator('.toggle-switch-label')
        .locator('visible=true')
        .filter({ hasText: 'Code' })
        .first()
        .click()
      await setEditorLayout(page, 'Split view').catch(() => {})
    })

    // 6. Share window
    await step('share-window', async () => {
      await openEditor(page, base, projectId)
      const shareBtn = page
        .getByRole('button', { name: 'Share', exact: true })
        .locator('visible=true')
        .first()
      await shareBtn.waitFor()
      await shareBtn.click()
      const modal = page
        .locator('.modal-dialog')
        .locator('visible=true')
        .filter({ hasText: /Share/ })
        .first()
      await modal.waitFor()
      const turnOn = modal
        .getByRole('button', { name: 'Turn on link sharing' })
        .locator('visible=true')
        .first()
      if (await turnOn.isVisible().catch(() => false)) {
        await turnOn.click()
        await modal.getByText('Link sharing is on').waitFor({ timeout: 10000 })
      }
      await modal
        .getByText('Loading…')
        .waitFor({ state: 'hidden', timeout: 10000 })
        .catch(() => {})
      const hasLinkSection = await modal
        .getByText(/Link sharing|Project access/)
        .first()
        .isVisible()
        .catch(() => false)
      if (!hasLinkSection) {
        throw new Error('Share modal did not show link sharing controls')
      }
      await page.waitForTimeout(300)
      const clip = clampClip(await modal.boundingBox(), 0)
      await saveClip('share-window', clip, modal)
      await page.keyboard.press('Escape')
    })

    // 7. History view with an older labelled version and "Restore this version"
    // Runs before review-comment-suggestion so the diff stays clean.
    await step('history-restore', async () => {
      await openEditor(page, base, projectId)
      await openFile(
        page,
        'chapter1.tex',
        'Preliminary measurements are listed below.'
      )
      await replaceDocText(
        page,
        'Preliminary measurements are listed below.',
        'Initial measurements are listed below.'
      )
      await waitUntilSaved(
        page,
        context,
        base,
        projectId,
        'chapter1.tex',
        'Initial measurements are listed below.'
      )

      const historyBtn = page
        .getByRole('button', { name: 'History', exact: true })
        .locator('visible=true')
        .first()
      await historyBtn.click()
      const firstVersion = page
        .locator('[data-testid="history-version"]')
        .locator('visible=true')
        .first()
      await firstVersion.waitFor({ timeout: 15000 })
      await firstVersion.getByRole('button', { name: 'More actions' }).click()
      await page
        .getByRole('menuitem', { name: 'Label this version' })
        .locator('visible=true')
        .first()
        .click()
      await page.getByLabel('New label name').fill('First draft')
      await page
        .locator('.modal')
        .getByRole('button', { name: 'Add label' })
        .click()
      const labelled = page
        .locator('[data-testid="history-version"]')
        .filter({ hasText: 'First draft' })
        .first()
      await labelled.waitFor({ timeout: 10000 })

      await openEditor(page, base, projectId)
      await openFile(
        page,
        'chapter1.tex',
        'Initial measurements are listed below.'
      )
      await replaceDocText(
        page,
        'Initial measurements are listed below.',
        'Updated measurements are listed below.'
      )
      await waitUntilSaved(
        page,
        context,
        base,
        projectId,
        'chapter1.tex',
        'Updated measurements are listed below.'
      )

      await page
        .getByRole('button', { name: 'History', exact: true })
        .locator('visible=true')
        .first()
        .click()
      await labelled.waitFor({ timeout: 15000 })
      await labelled
        .locator('[data-testid="history-version-details"]')
        .click({ position: { x: 20, y: 12 } })
      await page.waitForTimeout(800)
      await page
        .locator('.history-file-tree [role="treeitem"]')
        .locator('visible=true')
        .filter({ hasText: 'chapter1.tex' })
        .first()
        .click()
      await page
        .getByRole('button', { name: 'Restore this version', exact: true })
        .locator('visible=true')
        .first()
        .waitFor({ timeout: 10000 })
      await page.waitForTimeout(1000)

      const fileTree = page
        .locator('#history-file-tree')
        .locator('visible=true')
        .first()
      const historyMain = page
        .locator('.history-react')
        .locator('visible=true')
        .first()
      const baseRect = unionRects([
        await fileTree.boundingBox(),
        await historyMain.boundingBox(),
      ])
      const contentBottom = await measureContentBottom(page, [
        '.history-file-tree [role="treeitem"]',
        '[data-testid="history-version"]',
        '.cm-line',
      ])
      const height = Math.min(
        baseRect.height,
        Math.max(420, Math.ceil(contentBottom - baseRect.y + 24))
      )
      const clip = clampClip({ ...baseRect, height }, 0)
      await saveClip('history-restore', clip, historyMain)
    })

    // 8. Comment and suggested change in Reviewing mode with the Review panel open
    await step('review-comment-suggestion', async () => {
      await openEditor(page, base, projectId)
      await openFile(page, 'chapter1.tex', 'This sentence is ready for review.')
      // Hide the PDF pane so the editor and Review panel sit comfortably side by side.
      await setEditorLayout(page, 'Editor only')
      await selectDocRange(page, 'This sentence is ready for review.')
      // At 1280 px wide the toolbar may tuck Add comment inside the overflow menu.
      let addComment = page
        .locator('#toolbar-add-comment')
        .locator('visible=true')
        .first()
      if (!(await addComment.isVisible().catch(() => false))) {
        const more = page
          .locator('#toolbar-more')
          .locator('visible=true')
          .first()
        await more.waitFor({ timeout: 5000 })
        await more.click()
        addComment = page
          .locator('#popover-toolbar-overflow #toolbar-add-comment')
          .locator('visible=true')
          .first()
      }
      await addComment.waitFor({ timeout: 8000 })
      if (!(await addComment.isEnabled())) {
        throw new Error('Add comment button is disabled')
      }
      await addComment.click()
      const commentEditor = page
        .locator('.review-panel-add-comment-editor .cm-content')
        .locator('visible=true')
        .first()
      await commentEditor.waitFor({ timeout: 8000 })
      await commentEditor.click()
      await page.keyboard.type('Please check the wording here.')
      const submitComment = page
        .locator('.review-panel-add-comment-buttons')
        .getByRole('button', { name: 'Comment', exact: true })
        .locator('visible=true')
        .first()
      await submitComment.click()
      const reviewPanel = page
        .locator('[data-testid="review-panel"]')
        .locator('visible=true')
        .first()
      await reviewPanel
        .getByText('Please check the wording here.')
        .waitFor({ timeout: 10000 })

      await setEditingMode(page, 'reviewing')
      await page.evaluate(() => {
        const view = document.querySelector('.cm-content')?.cmView?.view
        if (!view) throw new Error('CodeMirror view is not ready')
        const text = view.state.doc.toString()
        const needle = 'measured values'
        const index = text.indexOf(needle)
        if (index < 0) throw new Error('Anchor phrase not found')
        view.dispatch({
          selection: { anchor: index + needle.length },
          scrollIntoView: true,
        })
        view.focus()
      })
      await page.keyboard.type(' (approximate)')
      await reviewPanel
        .locator('.review-panel-entry-change')
        .locator('visible=true')
        .first()
        .waitFor({ timeout: 10000 })
      await page
        .locator('.ol-cm-change-i')
        .locator('visible=true')
        .first()
        .waitFor({ timeout: 10000 })
      await page.waitForTimeout(400)
      const editorPane = page
        .locator('.ide-redesign-editor-container')
        .locator('visible=true')
        .first()
      const baseRect = unionRects([
        await editorPane.boundingBox(),
        await reviewPanel.boundingBox(),
      ])
      const contentBottom = await measureContentBottom(page, [
        '.cm-line',
        '[data-testid="review-panel"] .review-panel-entry',
      ])
      const height = Math.min(
        baseRect.height,
        Math.max(400, Math.ceil(contentBottom - baseRect.y + 36))
      )
      const clip = clampClip({ ...baseRect, height }, 0)
      await saveClip('review-comment-suggestion', clip, reviewPanel)
      await setEditingMode(page, 'editing').catch(() => {})
      await setEditorLayout(page, 'Split view').catch(() => {})
    })
  } finally {
    fs.rmSync(tempDocx, { force: true })
    if (projectId && csrf) {
      await context.request
        .delete(`${base}/project/${projectId}`, {
          headers: { 'X-Csrf-Token': csrf },
        })
        .catch(() => {})
    }
    if (changedTheme && csrf && previousTheme !== null) {
      await context.request
        .post(`${base}/user/settings`, {
          headers: { 'X-Csrf-Token': csrf },
          data: { overallTheme: previousTheme },
        })
        .catch(() => {})
    }
    await browser.close()
  }

  for (const { name } of HELP_PICTURES) {
    if (!results.some(r => r.name === name)) {
      record(name, false, { detail: 'step did not run' })
    }
  }

  fs.writeFileSync(
    path.join(out, 'results.json'),
    JSON.stringify(
      { viewport: VIEWPORT, deviceScale: DEVICE_SCALE, results },
      null,
      2
    )
  )
  const failed = results.filter(r => !r.ok).length
  console.log(`${results.length - failed}/${results.length} pictures saved`)
  process.exit(failed ? 1 : 0)
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main()
}
