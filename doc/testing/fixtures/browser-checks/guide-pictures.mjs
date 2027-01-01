// Captures the remaining step pictures for the /learn guides (help.pug) from a
// running test copy, at 1280 pixels wide in light theme, clipped to the part
// each step describes, under 60 KB each as WebP (or PNG if Pillow WebP is
// unavailable). Uses a throwaway account with a neutral email such as
// student@example.edu so no real name, email or host appears in public images.
//
// Usage:
//   CHECK_OWNER=student@example.edu \
//   CHECK_PASSWORD=... \
//   node guide-pictures.mjs <base> <outdir>
//
// Existing pictures from doc/testing/fixtures/editor-features/help-pictures.mjs
// are kept as they are; this script covers the steps that do not have one yet.
// Copy the saved .webp (or .png) files you accept into
// services/web/public/img/help/ and update any width/height listed below if
// results.json reports a different clip size.

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Shared with services/web/test/unit/src/views/help.test.mjs.
// width and height are CSS display dimensions (1x at 1280 px viewport).
// Update them after capturing on a live server if any clip size differs.
export const GUIDE_PICTURES = [
  { name: 'template-gallery', width: 960, height: 560 },
  { name: 'compiler-settings', width: 960, height: 562 },
  {
    name: 'project-export-menu',
    width: 250,
    height: 299,
    setting: 'enablePandocConversions',
  },
  { name: 'page-setup-window', width: 640, height: 629 },
  {
    name: 'symbol-draw-panel',
    width: 420,
    height: 340,
    setting: 'enableSymbolRecognition',
  },
  { name: 'project-health-panel', width: 189, height: 464 },
  {
    name: 'project-inspection-panel',
    width: 300,
    height: 520,
    setting: 'projectInspection.enable',
  },
  { name: 'review-comment-suggestion', width: 820, height: 376 },
  {
    name: 'storage-settings',
    width: 1156,
    height: 254,
    setting: 'storageQuota.defaultMB',
  },
  {
    name: 'handwriting-panel',
    width: 560,
    height: 520,
    setting: 'handwriting.enabled',
  },
  {
    name: 'git-clone-window',
    width: 720,
    height: 260,
    setting: 'enableGitBridge',
  },
  { name: 'equation-editor', width: 960, height: 463 },
  { name: 'insert-plot-window', width: 960, height: 813 },
  { name: 'slash-menu', width: 338, height: 216 },
  { name: 'project-search', width: 311, height: 430 },
  { name: 'presenter-view', width: 1100, height: 700 },
  { name: 'phone-editor', width: 796, height: 640 },
  { name: 'toolbox', width: 358, height: 560 },
  { name: 'circuit-maker', width: 960, height: 579 },
  // the one in use shows a thesis of eight chapters
  { name: 'project-map', width: 1100, height: 688 },
  { name: 'latex-practice', width: 800, height: 502 },
  { name: 'line-fit', width: 1000, height: 653 },
  // the two in use show a longer lab report
  { name: 'submit-check', width: 800, height: 692 },
  { name: 'slides-maker', width: 1000, height: 603 },
  { name: 'charts', width: 1000, height: 630 },
  { name: 'force-diagram', width: 1000, height: 602 },
  { name: 'hindi-typing', width: 800, height: 619 },
]

const VIEWPORT = { width: 1280, height: 800 }
const MAX_BYTES = 60 * 1024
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
This short report shows the structure of a simple document with one included section and a bibliography.
\\end{abstract}
\\section{Overview}
The measured values agree with Equation~\\eqref{eq:energy} and Reference~\\cite{alpha2024}.
See also~\\cite{missing2026} for an example of a missing citation in Project health.
\\begin{equation}\\label{eq:energy}
E = mc^2
\\end{equation}
\\include{chapter1}
\\bibliographystyle{plain}
\\bibliography{refs}
\\end{document}
`

const CHAPTER_1 = `\\section{Introduction}
This sentence is ready for review.
The measured values agree with the simple model in Equation~\\eqref{eq:energy}.
Preliminary measurements are listed below.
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
`

const COOLING_CSV = `time,temperature
0,80.0
5,61.3
10,48.9
15,40.9
20,35.4
`

const SLIDES_TEX = `\\documentclass{beamer}
\\usetheme{Madrid}
\\title{Cooling of a Metal Block}
\\author{Sample Author}
\\date{October 2026}
\\begin{document}
\\begin{frame}
\\titlepage
\\end{frame}
\\begin{frame}{What we measured}
\\begin{itemize}
\\item The temperature of the block once a minute
\\item The temperature of the room
\\end{itemize}
\\end{frame}
\\begin{frame}{Result}
The values agree with Newton's law of cooling:
\\[ T(t) = T_a + (T_0 - T_a)\\,e^{-kt} \\]
\\end{frame}
\\end{document}
`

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

function encodeUnderLimit(pngBuffer, maxBytes = MAX_BYTES) {
  const script = `
import io, sys
from PIL import Image, features
raw = sys.stdin.buffer.read()
limit = int(sys.argv[1])
if not features.check('webp'):
  sys.stdout.write('png\\n')
  sys.exit(0)
img = Image.open(io.BytesIO(raw)).convert('RGB')
half = img.resize((round(img.width / 2), round(img.height / 2)), Image.LANCZOS)
best = None
# The shots have two dots to a pixel. A picture that would need a low quality
# for that is saved with one.
for picture, qualities in ((img, (82, 74, 66)), (half, (86, 78, 70, 60, 50, 42, 35))):
  for quality in qualities:
    buf = io.BytesIO()
    picture.save(buf, format='WEBP', quality=quality, method=6)
    best = buf.getvalue()
    if len(best) <= limit:
      break
  if len(best) <= limit:
    break
sys.stdout.buffer.write(best)
`
  try {
    const out = execFileSync(
      'python3',
      ['-I', '-c', script, String(maxBytes)],
      {
        input: pngBuffer,
        maxBuffer: 20 * 1024 * 1024,
      }
    )
    if (out.length === 4 && out.toString() === 'png\n') {
      return { ext: 'png', data: pngBuffer }
    }
    return { ext: 'webp', data: out }
  } catch {
    return { ext: 'png', data: pngBuffer }
  }
}

function clampClip(rect, pad = 8) {
  if (!rect || rect.width <= 0 || rect.height <= 0) {
    throw new Error(`Empty clip box: ${JSON.stringify({ rect, pad })}`)
  }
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
    throw new Error(`Clip box outside viewport: ${JSON.stringify({ rect })}`)
  }
  return { x, y, width, height }
}

const roundClip = ({ x, y, width, height }) => ({
  x: Math.round(x),
  y: Math.round(y),
  width: Math.round(width),
  height: Math.round(height),
})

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
  const lower = host.toLowerCase()
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '[::1]' ||
    /\.example$/.test(lower) ||
    /^example\.(edu|com|org|net)$/.test(lower)
  )
}

async function openEditor(page, base, projectId) {
  await page.goto(`${base}/project/${projectId}`)
  await page.locator('.cm-content').locator('visible=true').first().waitFor({
    timeout: 25000,
  })
  await page.waitForTimeout(1500)
}

async function ensureFileTreeTab(page) {
  const tree = page.locator('[role="tree"]').locator('visible=true').first()
  if (await tree.isVisible().catch(() => false)) return
  await page
    .locator('.ide-rail')
    .getByRole('tab', { name: /file tree|files/i })
    .locator('visible=true')
    .first()
    .click()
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
      const view = (content => content?.cmView?.view ?? content?.cmTile?.view)(
        document.querySelector('.cm-content')
      )
      return Boolean(view && view.state.doc.toString().includes(needle))
    },
    mustContain,
    { timeout: 10000 }
  )
}

async function openRailTab(page, name) {
  const direct = page
    .locator('.ide-rail')
    .getByRole('tab', { name, exact: true })
    .locator('visible=true')
    .first()
  if (await direct.isVisible().catch(() => false)) {
    await direct.click()
    return true
  }
  const more = page
    .locator('#rail-dropdown-btn-more-options')
    .locator('visible=true')
    .first()
  if (!(await more.isVisible().catch(() => false))) {
    return false
  }
  await more.click()
  const overflow = page
    .locator('.ide-rail-overflow-dropdown.show')
    .locator('visible=true')
    .first()
  await overflow.waitFor({ timeout: 5000 })
  const item = overflow
    .getByRole('tab', { name, exact: true })
    .locator('visible=true')
    .first()
  if (!(await item.isVisible().catch(() => false))) {
    await page.keyboard.press('Escape').catch(() => {})
    return false
  }
  await item.click()
  return true
}

async function chooseFromMenu(page, menuName, itemName) {
  await page
    .getByRole('menuitem', { name: menuName, exact: true })
    .or(page.getByRole('button', { name: menuName, exact: true }))
    .locator('visible=true')
    .first()
    .click()
  await page
    .locator('.dropdown-menu.show')
    .getByText(itemName, { exact: true })
    .locator('visible=true')
    .last()
    .click()
}

// Puts the cursor on a new line at the end of the open file
// Opens a tool from its tile in the Toolbox, or only the Toolbox
async function openTool(page, name) {
  if (!(await openRailTab(page, 'Toolbox'))) {
    throw new Error('Toolbox rail tab not found')
  }
  const tile = page.locator('.toolbox-tile-main')
  await tile.first().waitFor({ timeout: 8000 })
  if (!name) return
  await tile.filter({ hasText: name }).first().click()
  await page.getByRole('dialog').first().waitFor({ timeout: 15000 })
  await page.waitForTimeout(1500)
}

async function startNewLine(page) {
  await page.evaluate(() => {
    const content = document.querySelector('.cm-content')
    const view = content?.cmView?.view ?? content?.cmTile?.view
    const end = view.state.doc.length
    view.dispatch({
      changes: { from: end, insert: '\n' },
      selection: { anchor: end + 1 },
      scrollIntoView: true,
    })
    view.focus()
  })
}

async function clickToolbarOrOverflow(page, buttonSelector) {
  let btn = page.locator(buttonSelector).locator('visible=true').first()
  if (!(await btn.isVisible().catch(() => false))) {
    const more = page.locator('#toolbar-more').locator('visible=true').first()
    await more.waitFor({ timeout: 5000 })
    await more.click()
    btn = page
      .locator(`#popover-toolbar-overflow ${buttonSelector}`)
      .locator('visible=true')
      .first()
  }
  await btn.waitFor({ timeout: 8000 })
  await btn.click()
}

async function selectDocRange(page, needle) {
  await page.evaluate(target => {
    const view = (content => content?.cmView?.view ?? content?.cmTile?.view)(
      document.querySelector('.cm-content')
    )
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

async function setEditingMode(page, targetMode) {
  const switcher = page
    .locator('.review-mode-switcher > button')
    .locator('visible=true')
    .first()
  await switcher.waitFor({ timeout: 5000 })
  const currentClass = (await switcher.getAttribute('class')) ?? ''
  if (currentClass.split(/\s+/).includes(targetMode)) return
  await switcher.click()
  const description =
    targetMode === 'reviewing'
      ? 'Edits become suggestions'
      : 'Edit content directly'
  await page
    .locator('.dropdown-menu.show')
    .getByText(description)
    .locator('visible=true')
    .first()
    .click()
  await page
    .locator(`.review-mode-switcher > button.${targetMode}`)
    .locator('visible=true')
    .first()
    .waitFor({ timeout: 5000 })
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

async function main() {
  // Loaded dynamically so unit tests can import GUIDE_PICTURES without Playwright.
  const { api, base, check, output, removeLater, run, step } =
    await import('./lib.mjs')
  await run({ accounts: ['owner'] }, async ({ owner }, browser) => {
    let baseHost = ''
    try {
      baseHost = new URL(base).hostname
    } catch {
      throw new Error(`Invalid base URL: ${base}`)
    }

    const storageState = await owner.context.storageState()
    const context = await browser.newContext({
      viewport: VIEWPORT,
      deviceScaleFactor: 2,
      colorScheme: 'light',
      storageState,
    })
    context.setDefaultTimeout(15000)
    const page = await context.newPage()

    const byName = new Map(GUIDE_PICTURES.map(entry => [entry.name, entry]))
    const results = []
    let previousTheme = null
    let changedTheme = false

    const warnIfPersonal = async (name, locator) => {
      if (!locator) return
      const visible = (await locator.innerText().catch(() => '')) ?? ''
      if (
        owner.email &&
        !isPlaceholderEmail(owner.email) &&
        visible.toLowerCase().includes(owner.email.toLowerCase())
      ) {
        console.warn(
          `WARN ${name}: visible text contains CHECK_OWNER (${owner.email}); use a neutral @example.edu account`
        )
      }
      if (baseHost && !isLocalHost(baseHost) && visible.includes(baseHost)) {
        console.warn(
          `WARN ${name}: visible text contains server host (${baseHost}); redact before publishing`
        )
      }
    }

    const saveClip = async (name, clip, checkLocator, from = page) => {
      await warnIfPersonal(name, checkLocator)
      const png = await from.screenshot({ clip })
      const { ext, data } = encodeUnderLimit(png, MAX_BYTES)
      const file = `${name}.${ext}`
      fs.writeFileSync(output(file), data)
      const expected = byName.get(name)
      const sizeNote =
        expected &&
        (expected.width !== clip.width || expected.height !== clip.height)
          ? `; list says ${expected.width}x${expected.height}`
          : ''
      const ok = data.length <= MAX_BYTES
      check(
        name,
        ok,
        `${file} ${clip.width}x${clip.height} ${Math.round(data.length / 1024)} KB${sizeNote}`
      )
      results.push({
        name,
        file,
        width: clip.width,
        height: clip.height,
        bytes: data.length,
        ok,
      })
    }

    const capture = async (name, fn) => {
      await step(page, name, async () => {
        const outcome = await fn()
        if (outcome?.skipped) {
          console.log('SKIP', name, '|', outcome.skipped)
          results.push({ name, skipped: outcome.skipped })
        }
      })
    }

    try {
      const userSettingsRaw = await owner.page
        .locator('meta[name="ol-userSettings"]')
        .getAttribute('content')
      if (userSettingsRaw) {
        const parsed = JSON.parse(userSettingsRaw)
        if (typeof parsed.overallTheme === 'string') {
          previousTheme = parsed.overallTheme
        }
      }
      if (previousTheme !== 'light-') {
        const res = await api(owner, 'POST', '/user/settings', {
          overallTheme: 'light-',
        })
        if (res.status < 200 || res.status >= 300) {
          throw new Error(`Could not switch to light theme: HTTP ${res.status}`)
        }
        changedTheme = true
      }

      const zipBytes = buildZip({
        'main.tex': MAIN_TEX,
        'chapter1.tex': CHAPTER_1,
        'refs.bib': REFS_BIB,
        'data/cooling.csv': COOLING_CSV,
      })
      const slidesZip = buildZip({ 'main.tex': SLIDES_TEX })
      const uploadProject = async (zipBytes, title) => {
        const upload = await owner.page.evaluate(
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
            return {
              status: res.status,
              body: await res.json().catch(() => null),
            }
          },
          [zipBytes.toString('base64'), owner.csrf, title]
        )
        if (upload.status !== 200 || !upload.body?.project_id) {
          throw new Error(`Sample project upload failed: HTTP ${upload.status}`)
        }
        return removeLater(owner, upload.body.project_id)
      }
      const projectId = await uploadProject(zipBytes, PROJECT_TITLE)

      await capture('template-gallery', async () => {
        const response = await page.goto(`${base}/templates`)
        if (!response || response.status() === 404) {
          return { skipped: 'template gallery is off' }
        }
        const search = page.locator('#gallery-search-form-control').first()
        const shown = await search
          .waitFor({ timeout: 8000 })
          .then(() => true)
          .catch(() => false)
        if (!shown) {
          return { skipped: 'template gallery search is not shown' }
        }
        await page
          .locator(
            '.gallery-container > *, [role="status"]:has-text("No templates found")'
          )
          .first()
          .waitFor({ timeout: 10000 })
          .catch(() => {})
        if ((await page.locator('.gallery-container > *').count()) === 0) {
          return { skipped: 'no templates published' }
        }
        const container = page.locator('main#main-content .container').first()
        await page.waitForTimeout(400)
        const rect = await container.boundingBox()
        const height = Math.min(rect?.height ?? 0, 560)
        await saveClip(
          'template-gallery',
          clampClip({ ...rect, height }, 4),
          container
        )
      })

      await capture('compiler-settings', async () => {
        await openEditor(page, base, projectId)
        await page
          .locator('.ide-rail')
          .getByRole('button', { name: 'Settings' })
          .locator('visible=true')
          .first()
          .click()
        const modal = page
          .locator('.modal-dialog')
          .locator('visible=true')
          .first()
        await modal.waitFor({ timeout: 8000 })
        const tab = modal
          .locator('.ide-settings-tab-link-button')
          .filter({ hasText: 'Compiler' })
          .first()
        await tab.click()
        await modal
          .locator('.ide-settings-tab-content')
          .getByText('Compiler')
          .first()
          .waitFor()
        await page.waitForTimeout(250)
        await saveClip(
          'compiler-settings',
          clampClip(await modal.boundingBox(), 0),
          modal
        )
        await page.keyboard.press('Escape')
      })

      await capture('project-export-menu', async () => {
        await openEditor(page, base, projectId)
        const toggle = page
          .locator('#project-title-options')
          .locator('visible=true')
          .first()
        await toggle.waitFor({ timeout: 5000 })
        await toggle.click()
        const openMenu = page
          .locator('.dropdown-menu.show')
          .locator('visible=true')
          .first()
        await openMenu.waitFor({ timeout: 5000 })
        const menu = openMenu.filter({
          hasText: 'Export as Word document (.docx)',
        })
        if (!(await menu.isVisible().catch(() => false))) {
          await page.keyboard.press('Escape').catch(() => {})
          return { skipped: 'document exports are off' }
        }
        await page.waitForTimeout(200)
        const clip = clampClip(
          unionRects([await toggle.boundingBox(), await menu.boundingBox()]),
          2
        )
        await saveClip('project-export-menu', clip, menu)
        await page.keyboard.press('Escape')
      })

      await capture('page-setup-window', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await chooseFromMenu(page, 'Format', 'Page setup…')
        const modal = page
          .locator('.modal-dialog')
          .locator('visible=true')
          .filter({ hasText: 'Page setup' })
          .first()
        await modal.waitFor({ timeout: 8000 })
        await modal.locator('#page-setup-fontSize').waitFor({ timeout: 5000 })
        await page.waitForTimeout(700) // the window slides in
        await saveClip(
          'page-setup-window',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await page.keyboard.press('Escape')
      })

      await capture('symbol-draw-panel', async () => {
        await openEditor(page, base, projectId)
        const exposed = JSON.parse(
          (await page
            .locator('meta[name="ol-ExposedSettings"]')
            .getAttribute('content')) || '{}'
        )
        if (!exposed.enableSymbolRecognition) {
          return { skipped: 'symbol recognition is off' }
        }
        await openFile(page, 'main.tex', '\\documentclass')
        await chooseFromMenu(page, 'Insert', 'Symbol')
        const palette = page
          .locator('.symbol-palette')
          .locator('visible=true')
          .first()
        await palette.waitFor({ timeout: 8000 })
        await palette
          .locator('.symbol-palette-draw-toggle')
          .locator('visible=true')
          .first()
          .click()
        await palette
          .locator('canvas[aria-label="Draw a symbol"]')
          .waitFor({ timeout: 15000 })
        await page.waitForTimeout(300)
        await saveClip(
          'symbol-draw-panel',
          clampClip(await palette.boundingBox(), 2),
          palette
        )
        await page.keyboard.press('Escape')
      })

      await capture('project-health-panel', async () => {
        await openEditor(page, base, projectId)
        const recompile = page
          .getByRole('button', { name: 'Recompile', exact: true })
          .locator('visible=true')
          .first()
        await recompile.waitFor({ timeout: 10000 })
        await Promise.all([
          page.waitForResponse(
            r => /\/compile/.test(r.url()) && r.request().method() === 'POST',
            { timeout: 90000 }
          ),
          recompile.click(),
        ])
        if (!(await openRailTab(page, 'Project health'))) {
          throw new Error('Project health rail tab not found')
        }
        const panel = page
          .locator('.project-health-panel')
          .locator('visible=true')
          .first()
        await panel.waitFor({ timeout: 10000 })
        await page.waitForTimeout(400)
        const rect = await panel.boundingBox()
        const height = Math.min(rect?.height ?? 0, 460)
        await saveClip(
          'project-health-panel',
          clampClip({ ...rect, height }, 2),
          panel
        )
      })

      await capture('project-inspection-panel', async () => {
        await openEditor(page, base, projectId)
        const exposed = JSON.parse(
          (await page
            .locator('meta[name="ol-ExposedSettings"]')
            .getAttribute('content')) || '{}'
        )
        if (!exposed.enableProjectInspection) {
          return { skipped: 'project inspection is off' }
        }
        if (!(await openRailTab(page, 'Project inspection'))) {
          throw new Error('Project inspection rail tab not found')
        }
        const panel = page
          .locator('.project-inspection-panel')
          .locator('visible=true')
          .first()
        await panel.waitFor({ timeout: 10000 })
        const analyze = panel
          .getByRole('button', { name: 'Analyze Project' })
          .first()
        await analyze.click()
        await panel
          .locator('[id^="project-inspection-overview-"]')
          .first()
          .waitFor({ timeout: 30000 })
          .catch(() => {})
        await page.waitForTimeout(400)
        const rect = await panel.boundingBox()
        const height = Math.min(rect?.height ?? 0, 560)
        await saveClip(
          'project-inspection-panel',
          clampClip({ ...rect, height }, 2),
          panel
        )
      })

      await capture('review-comment-suggestion', async () => {
        await openEditor(page, base, projectId)
        await openFile(
          page,
          'chapter1.tex',
          'This sentence is ready for review.'
        )
        await setEditorLayout(page, 'Editor only')
        await selectDocRange(page, 'This sentence is ready for review.')
        await page.keyboard.press('ControlOrMeta+Shift+C')
        const commentEditor = page
          .locator('.review-panel-add-comment-editor .cm-content')
          .locator('visible=true')
          .first()
        await commentEditor.waitFor({ timeout: 8000 })
        await commentEditor.click()
        await page.keyboard.type('Please check the wording here.')
        await page
          .locator('.review-panel-add-comment-buttons')
          .getByRole('button', { name: 'Comment', exact: true })
          .locator('visible=true')
          .first()
          .click()
        const reviewPanel = page
          .locator('[data-testid="review-panel"]')
          .locator('visible=true')
          .first()
        await reviewPanel
          .getByText('Please check the wording here.')
          .waitFor({ timeout: 10000 })
        await setEditingMode(page, 'reviewing')
        await page.evaluate(() => {
          const view = (content =>
            content?.cmView?.view ?? content?.cmTile?.view)(
            document.querySelector('.cm-content')
          )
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
        // the cursor back in the sentence with the comment, so that the panel
        // shows both entries
        await selectDocRange(page, 'sentence')
        await page.keyboard.press('ArrowLeft')
        await page.waitForTimeout(800)
        await page
          .locator('.ol-cm-change-i')
          .locator('visible=true')
          .first()
          .waitFor({ timeout: 10000 })
        await page.waitForTimeout(300)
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
          Math.max(360, Math.ceil(contentBottom - baseRect.y + 32))
        )
        await saveClip(
          'review-comment-suggestion',
          // the left part has all there is to see
          clampClip(
            { ...baseRect, width: Math.min(baseRect.width, 820), height },
            0
          ),
          reviewPanel
        )
        await setEditingMode(page, 'editing').catch(() => {})
        await setEditorLayout(page, 'Split view').catch(() => {})
      })

      await capture('storage-settings', async () => {
        await page.goto(`${base}/user/settings`)
        await page
          .locator('main h1, #email, #storage')
          .first()
          .waitFor({ timeout: 10000 })
        const heading = page.locator('#storage').first()
        const shown = await heading
          .waitFor({ timeout: 4000 })
          .then(() => true)
          .catch(() => false)
        if (!shown) {
          return { skipped: 'storage quota is off' }
        }
        await page.evaluate(() => {
          document.querySelector('#storage')?.scrollIntoView({ block: 'start' })
        })
        await page.waitForTimeout(300)
        const sectionInfo = await page.evaluate(() => {
          const h = document.querySelector('#storage')
          if (!h) return null
          const start = h.getBoundingClientRect()
          let bottom = start.bottom
          let right = start.right
          let sectionText = h.textContent || ''
          let el = h.nextElementSibling
          while (el && el.tagName !== 'HR') {
            const r = el.getBoundingClientRect()
            if (r.width > 0 && r.height > 0) {
              bottom = Math.max(bottom, r.bottom)
              right = Math.max(right, r.right)
            }
            sectionText += '\n' + (el.textContent || '')
            el = el.nextElementSibling
          }
          return {
            rect: {
              x: start.x,
              y: start.y,
              width: Math.max(start.width, right - start.x),
              height: bottom - start.y,
            },
            sectionText,
          }
        })
        if (!sectionInfo) {
          throw new Error('Could not measure storage settings section')
        }
        const sectionLocator = {
          innerText: async () => sectionInfo.sectionText,
        }
        await saveClip(
          'storage-settings',
          clampClip(sectionInfo.rect, 8),
          sectionLocator
        )
      })

      await capture('equation-editor', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'chapter1.tex', 'Preliminary measurements')
        await startNewLine(page)
        await chooseFromMenu(page, 'Insert', 'Equation editor')
        const modal = page.getByRole('dialog').locator('visible=true').first()
        const field = modal.locator('math-field')
        await field.waitFor({ timeout: 15000 })
        await field.click()
        await page.keyboard.type('T=T_a', { delay: 40 })
        await page.keyboard.press('ArrowRight')
        await page.keyboard.type('+(T_0', { delay: 40 })
        await page.keyboard.press('ArrowRight')
        await page.keyboard.type('-T_a', { delay: 40 })
        await page.keyboard.press('ArrowRight')
        await page.keyboard.type(')e^-kt', { delay: 40 })
        await page.waitForTimeout(500)
        await saveClip(
          'equation-editor',
          clampClip(
            await modal.locator('.modal-content').first().boundingBox(),
            0
          ),
          modal
        )
        await modal.getByRole('button', { name: 'Cancel' }).click()
      })

      await capture('insert-plot-window', async () => {
        // tall enough for the whole dialog
        await page.setViewportSize({ width: 1280, height: 1000 })
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await chooseFromMenu(page, 'Insert', 'Plot')
        const modal = page.getByRole('dialog').locator('visible=true').first()
        await modal.getByText('Data file', { exact: true }).click()
        await modal.getByText('data/cooling.csv').first().waitFor({
          state: 'attached',
          timeout: 10000,
        })
        await modal.locator('#insert-plot-xlabel').fill('Time (min)')
        await modal
          .locator('#insert-plot-ylabel')
          .fill('Temperature ($^\\circ$C)')
        await modal
          .locator('#insert-plot-caption')
          .fill('Cooling of the metal block')
        await page.waitForTimeout(400)
        await saveClip(
          'insert-plot-window',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await modal.getByRole('button', { name: 'Cancel' }).click()
        await page.setViewportSize(VIEWPORT)
      })

      await capture('slash-menu', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'chapter1.tex', 'Preliminary measurements')
        await startNewLine(page)
        await page.keyboard.type('/')
        const popup = page.locator('.cm-tooltip-autocomplete').first()
        await popup.waitFor({ timeout: 5000 })
        await page.waitForTimeout(400)
        const line = page.locator('.cm-activeLine').first()
        const [popupBox, lineBox] = [
          await popup.boundingBox(),
          await line.boundingBox(),
        ]
        await saveClip(
          'slash-menu',
          clampClip(
            {
              x: lineBox.x,
              y: lineBox.y - 60,
              width: popupBox.x + popupBox.width - lineBox.x + 60,
              height: popupBox.y + popupBox.height - lineBox.y + 60,
            },
            8
          ),
          popup
        )
        await page.keyboard.press('Escape')
        await page.keyboard.press('Backspace')
      })

      await capture('project-search', async () => {
        await openEditor(page, base, projectId)
        if (!(await openRailTab(page, 'Project search'))) {
          throw new Error('Project search rail tab not found')
        }
        // the panel is narrow in this window, so pull its edge to the right
        const panel = page.locator('#ide-rail-tabs-tabpane-full-project-search')
        const narrow = await panel.boundingBox()
        const edge = narrow.x + narrow.width + 3
        await page.mouse.move(edge, 600)
        await page.mouse.down()
        await page.mouse.move(edge + 130, 600, { steps: 5 })
        await page.mouse.up()
        await panel.getByLabel('Search', { exact: true }).first().fill('values')
        await page.keyboard.press('Enter')
        await panel.getByLabel('Replace with').fill('readings')
        await page.waitForTimeout(1500)
        const rect = await panel.boundingBox()
        await saveClip(
          'project-search',
          clampClip({ ...rect, height: Math.min(rect.height, 430) }, 0),
          panel
        )
      })

      await capture('presenter-view', async () => {
        const slidesId = await uploadProject(slidesZip, 'Sample Talk')
        await openEditor(page, base, slidesId)
        await setEditorLayout(page, 'Split view')
        await page.locator('.pdfViewer .page canvas').first().waitFor({
          timeout: 90000,
        })
        await page.waitForTimeout(2000)
        await page
          .getByRole('button', { name: 'PDF zoom level' })
          .locator('visible=true')
          .first()
          .click()
        const opened = context.waitForEvent('page')
        await page
          .locator('.dropdown-menu.show')
          .getByText('Presenter view', { exact: true })
          .click()
        const presenter = await opened
        await presenter.setViewportSize({ width: 1100, height: 700 })
        await presenter
          .getByRole('button', { name: 'Next slide' })
          .click({ timeout: 15000 })
        await presenter.waitForTimeout(2500)
        await saveClip(
          'presenter-view',
          { x: 0, y: 0, width: 1100, height: 700 },
          presenter.locator('body'),
          presenter
        )
        await presenter.close()
      })

      await capture('phone-editor', async () => {
        const phoneContext = await browser.newContext({
          viewport: { width: 390, height: 640 },
          deviceScaleFactor: 2,
          colorScheme: 'light',
          hasTouch: true,
          isMobile: true,
          storageState,
        })
        try {
          const phone = await phoneContext.newPage()
          await openEditor(phone, base, projectId)
          await phone
            .getByText('Essential cookies only')
            .click({ timeout: 1500 })
            .catch(() => {})
          const shots = [await phone.screenshot()]
          await phone
            .getByRole('tab', { name: 'PDF' })
            .or(phone.getByRole('button', { name: 'PDF', exact: true }))
            .first()
            .click()
          await phone.locator('.pdfViewer .page canvas').first().waitFor({
            timeout: 90000,
          })
          await phone.waitForTimeout(2500)
          shots.push(await phone.screenshot())
          const sheet = await context.newPage()
          const pictures = shots.map(
            png =>
              `<img width="390" height="640" src="data:image/png;base64,${png.toString('base64')}">`
          )
          await sheet.setContent(
            `<body style="margin:0;display:flex;gap:16px;background:#e7e9ee">${pictures.join('')}`
          )
          await sheet.waitForTimeout(300)
          await saveClip(
            'phone-editor',
            { x: 0, y: 0, width: 796, height: 640 },
            phone.locator('body'),
            sheet
          )
          await sheet.close()
        } finally {
          await phoneContext.close()
        }
      })

      await capture('toolbox', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await openTool(page)
        const panel = page.locator('.toolbox-panel').first()
        const rect = await panel.boundingBox()
        await saveClip(
          'toolbox',
          clampClip(
            { x: 0, y: rect.y, width: rect.x + rect.width, height: 560 },
            0
          ),
          panel
        )
      })

      await capture('circuit-maker', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await openTool(page, 'Circuit')
        const modal = page.getByRole('dialog').first()
        await modal.getByText('Voltage divider').click()
        await page.waitForTimeout(800)
        await saveClip(
          'circuit-maker',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await modal.getByRole('button', { name: 'Cancel' }).click()
      })

      await capture('project-map', async () => {
        await openEditor(page, base, projectId)
        await openTool(page, 'Project map')
        await page.waitForTimeout(4000)
        await saveClip(
          'project-map',
          { x: 0, y: 0, ...VIEWPORT },
          page.getByRole('dialog').first()
        )
        await page.keyboard.press('Escape')
      })

      await capture('latex-practice', async () => {
        await openEditor(page, base, projectId)
        await openTool(page, 'LaTeX practice')
        const modal = page.getByRole('dialog').first()
        await modal.getByText('Five a day').first().click()
        await page.waitForTimeout(1500)
        await page.keyboard.type('x^2')
        await page.waitForTimeout(800)
        await saveClip(
          'latex-practice',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await page.keyboard.press('Escape')
      })

      await capture('line-fit', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await openTool(page, 'Line fit')
        const modal = page.getByRole('dialog').first()
        await modal.getByRole('button', { name: 'Example' }).click()
        await page.waitForTimeout(1000)
        await saveClip(
          'line-fit',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await modal.getByRole('button', { name: 'Cancel' }).click()
      })

      await capture('submit-check', async () => {
        await openEditor(page, base, projectId)
        await openTool(page, 'Ready to submit')
        await page.waitForTimeout(3000)
        const modal = page.getByRole('dialog').first()
        await saveClip(
          'submit-check',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await page.keyboard.press('Escape')
      })

      await capture('slides-maker', async () => {
        await openEditor(page, base, projectId)
        await openTool(page, 'Slides from this report')
        await page.waitForTimeout(3000)
        const modal = page.getByRole('dialog').first()
        await saveClip(
          'slides-maker',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await page.keyboard.press('Escape')
      })

      await capture('charts', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await openTool(page, 'Charts')
        const modal = page.getByRole('dialog').first()
        await modal.getByRole('button', { name: 'Example' }).click()
        await page.waitForTimeout(1000)
        await saveClip(
          'charts',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await modal.getByRole('button', { name: 'Cancel' }).click()
      })

      await capture('force-diagram', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await openTool(page, 'Force diagram')
        const modal = page.getByRole('dialog').first()
        await modal.getByText('Block on a slope').first().click()
        await page.waitForTimeout(1000)
        await saveClip(
          'force-diagram',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await modal.getByRole('button', { name: 'Cancel' }).click()
      })

      await capture('hindi-typing', async () => {
        await openEditor(page, base, projectId)
        await openFile(page, 'main.tex', '\\documentclass')
        await openTool(page, 'Type in Hindi')
        const modal = page.getByRole('dialog').first()
        await page.keyboard.type('namaste, mera naam asha hai.')
        await page.waitForTimeout(1000)
        await saveClip(
          'hindi-typing',
          roundClip(
            await modal.locator('.modal-content').first().boundingBox()
          ),
          modal
        )
        await modal.getByRole('button', { name: 'Cancel' }).click()
      })

      await capture('handwriting-panel', async () => {
        await openEditor(page, base, projectId)
        const exposed = JSON.parse(
          (await page
            .locator('meta[name="ol-ExposedSettings"]')
            .getAttribute('content')) || '{}'
        )
        if (!exposed.handwritingEnabled) {
          return { skipped: 'handwriting is off' }
        }
        await openFile(page, 'main.tex', '\\documentclass')
        await clickToolbarOrOverflow(page, '#toolbar-handwriting')
        const modal = page
          .locator('.modal-dialog')
          .locator('visible=true')
          .filter({ has: page.locator('#handwriting-mode-write') })
          .first()
        await modal.waitFor({ timeout: 8000 })
        await page.waitForTimeout(200)
        await saveClip(
          'handwriting-panel',
          clampClip(await modal.boundingBox(), 0),
          modal
        )
        await page.keyboard.press('Escape')
      })

      await capture('git-clone-window', async () => {
        await openEditor(page, base, projectId)
        if (!(await openRailTab(page, 'Integrations'))) {
          return { skipped: 'git bridge is off' }
        }
        const panel = page
          .locator('.integrations-panel')
          .locator('visible=true')
          .first()
        await panel.waitFor({ timeout: 8000 })
        const gitCard = panel
          .getByText('Git', { exact: true })
          .locator('visible=true')
          .first()
        if (!(await gitCard.isVisible().catch(() => false))) {
          return { skipped: 'git bridge is off' }
        }
        await gitCard.click()
        const modal = page.locator('.modal-dialog#git-sync-modal').first()
        await modal.waitFor({ timeout: 8000 })
        await page.waitForTimeout(200)
        await saveClip(
          'git-clone-window',
          clampClip(await modal.boundingBox(), 0),
          modal
        )
        await modal.getByRole('button', { name: 'Close', exact: true }).click()
      })
    } finally {
      if (changedTheme && previousTheme !== null) {
        await api(owner, 'POST', '/user/settings', {
          overallTheme: previousTheme,
        }).catch(() => {})
      }
      await context.close().catch(() => {})
      fs.writeFileSync(
        output('results.json'),
        JSON.stringify(
          { viewport: VIEWPORT, maxBytes: MAX_BYTES, results },
          null,
          2
        )
      )
    }
  })
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  await main()
}
