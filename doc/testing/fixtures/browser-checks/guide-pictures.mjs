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
  { name: 'page-setup-window', width: 520, height: 600 },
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
  { name: 'review-comment-suggestion', width: 920, height: 420 },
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
best = None
for quality in (82, 74, 66, 58, 50, 42, 35):
  buf = io.BytesIO()
  img.save(buf, format='WEBP', quality=quality, method=6)
  data = buf.getvalue()
  best = data
  if len(data) <= limit:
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
      const view = document.querySelector('.cm-content')?.cmView?.view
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
    const view = document.querySelector('.cm-content')?.cmView?.view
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
      deviceScaleFactor: 1,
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

    const saveClip = async (name, clip, checkLocator) => {
      await warnIfPersonal(name, checkLocator)
      const png = await page.screenshot({ clip })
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
      })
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
        [zipBytes.toString('base64'), owner.csrf, PROJECT_TITLE]
      )
      if (upload.status !== 200 || !upload.body?.project_id) {
        throw new Error(`Sample project upload failed: HTTP ${upload.status}`)
      }
      const projectId = removeLater(owner, upload.body.project_id)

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
        await clickToolbarOrOverflow(page, '#toolbar-page-setup')
        const modal = page
          .locator('.modal-dialog')
          .locator('visible=true')
          .filter({ hasText: 'Page setup' })
          .first()
        await modal.waitFor({ timeout: 8000 })
        await modal.locator('#fontSize').waitFor({ timeout: 5000 })
        await page.waitForTimeout(200)
        await saveClip(
          'page-setup-window',
          clampClip(await modal.boundingBox(), 0),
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
        await clickToolbarOrOverflow(page, '#toolbar-toggle-symbol-palette')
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
        await clickToolbarOrOverflow(page, '#toolbar-add-comment')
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
          clampClip({ ...baseRect, height }, 0),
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
