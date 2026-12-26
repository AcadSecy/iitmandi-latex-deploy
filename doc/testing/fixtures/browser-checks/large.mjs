// A large project in the browser, in Code and in Visual: one LaTeX file of
// 15,000 lines (headings, labels, citations, formulas and Hindi paragraphs),
// a bibliography of 2,000 entries and 150 small files. Measures time until
// typing works, the longest pause while 200 letters are typed, scroll time,
// search time in the file and in the whole project, and outline update time.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... node large.mjs <base> <outdir>
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { base, check, removeLater, run, shot, step } from './lib.mjs'

const MAIN_LINES = 15000
const BIB_ENTRIES = 2000
const SMALL_FILES = 150
const MAIN_NEEDLE = 'LARGECHECK_MAIN_NEEDLE'
const SMALL_NEEDLE = 'LARGECHECK_SMALL_NEEDLE'
const OUTLINE_HEADING = 'LargeCheckUpdatedHeading'

// Limits far above what a normal laptop needs, so only real stalls fail.
const LIMITS = {
  typeableMs: {
    max: 15000,
    why: 'Fifteen seconds leaves wide room to load and parse a 15,000-line file before typing works.',
  },
  longestPauseMs: {
    max: 500,
    why: 'Half a second per keystroke is clearly sluggish even on a busy laptop and flags main-thread stalls.',
  },
  scrollMs: {
    max: 10000,
    why: 'Ten seconds for twenty stepped scroll frames leaves wide room for layout and math painting.',
  },
  fileSearchMs: {
    max: 3000,
    why: 'Three seconds for one literal search in the open file catches quadratic scans.',
  },
  projectSearchMs: {
    max: 30000,
    why: 'Thirty seconds covers a cold snapshot download of 152 files plus search on a slow runner.',
  },
  outlineMs: {
    max: 5000,
    why: 'Five seconds covers the outline debounce max wait (1 second) plus reparsing on a busy laptop.',
  },
}

function buildMainTex() {
  const lines = [
    '\\documentclass{article}',
    '\\usepackage{amsmath}',
    '\\usepackage{fontspec}',
    '\\title{Large Project Check}',
    '\\author{Test Author}',
    '\\newcommand{\\myvec}[1]{\\mathbf{#1}}',
    '\\newtheorem{theorem}{Theorem}',
    '\\begin{document}',
    '\\maketitle',
  ]
  let block = 0
  while (lines.length < MAIN_LINES - 3) {
    block++
    if (block % 10 === 1) {
      lines.push(
        `\\section{Section ${block} अध्याय ${block}}\\label{sec:${block}}`
      )
    } else if (block % 5 === 1) {
      lines.push(`\\subsection{Subsection ${block}}\\label{subsec:${block}}`)
    } else {
      lines.push(`\\subsubsection{Part ${block}}\\label{subsub:${block}}`)
    }
    lines.push(
      `This paragraph discusses model ${block} with reference \\ref{eq:${block}} and citation \\cite{ref${(block % BIB_ENTRIES) + 1}}. We compute $\\myvec{x}_{${block}} = \\alpha + \\beta$ inline.`,
      'यह हिंदी अनुच्छेद है जिसमें विज्ञान, गणित और साहित्य के कुछ शब्द हैं। अनुसंधान में समय और मेमोरी का सही उपयोग आवश्यक होता है।',
      '\\begin{equation}',
      `  E_{${block}} = \\sum_{i=1}^{n} \\frac{a_i + b_i}{1 + x_i^2} + \\int_0^1 t^{${block % 7}}\\,dt \\label{eq:${block}}`,
      '\\end{equation}',
      '\\begin{itemize}',
      `  \\item First point for block ${block} with \\textbf{bold} text and \\emph{emphasis}.`,
      `  \\item Second point citing \\cite{ref${((block + 17) % BIB_ENTRIES) + 1}}.`,
      '\\end{itemize}',
      `Another line with ${block === 500 ? MAIN_NEEDLE : `token${block}`} and commonword here.`,
      ''
    )
  }
  const body = lines.slice(0, MAIN_LINES - 3)
  body.push(
    '\\bibliographystyle{plain}',
    '\\bibliography{refs}',
    '\\end{document}'
  )
  return body.join('\n')
}

function buildBib() {
  const entries = []
  for (let i = 1; i <= BIB_ENTRIES; i++) {
    entries.push(
      `@article{ref${i},\n` +
        `  author = {Author One and M\\"{u}ller, Two and Ren\\'e Three},\n` +
        `  title = {Study ${i} on large LaTeX documents and हिंदी पाठ},\n` +
        '  journal = {Journal of Testing},\n' +
        `  year = {${1950 + (i % 76)}},\n` +
        `  volume = {${(i % 50) + 1}},\n` +
        '  pages = {1--20}\n}'
    )
  }
  return entries.join('\n\n') + '\n'
}

const MAKE_ZIP = `
import os, sys, zipfile
src, dest = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dest, 'w', zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src):
        for name in sorted(files):
            full = os.path.join(root, name)
            zf.write(full, os.path.relpath(full, src))
`

function buildProjectZip() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'large-check-'))
  try {
    const src = path.join(dir, 'project')
    const sections = path.join(src, 'sections')
    fs.mkdirSync(sections, { recursive: true })
    fs.writeFileSync(path.join(src, 'main.tex'), buildMainTex(), 'utf8')
    fs.writeFileSync(path.join(src, 'refs.bib'), buildBib(), 'utf8')
    for (let i = 1; i <= SMALL_FILES; i++) {
      const name = `note-${String(i).padStart(3, '0')}.tex`
      const text =
        `% Small note ${i}\n` +
        `\\subsection{Note ${i}}\n` +
        `This small file contains commonword and note text ${i}.\n` +
        'यह छोटी फ़ाइल है।\n' +
        (i === SMALL_FILES ? `${SMALL_NEEDLE}\n` : '')
      fs.writeFileSync(path.join(sections, name), text, 'utf8')
    }
    const zipPath = path.join(dir, 'large-project.zip')
    execFileSync('python3', ['-I', '-c', MAKE_ZIP, src, zipPath])
    return fs.readFileSync(zipPath)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

async function uploadLargeProject(owner) {
  const buffer = buildProjectZip()
  const response = await owner.context.request.post(
    `${base}/project/new/upload`,
    {
      headers: {
        'x-csrf-token': owner.csrf,
        accept: 'application/json',
      },
      timeout: 120000,
      multipart: {
        name: 'Browser check: large.zip',
        keepName: 'true',
        qqfile: {
          name: 'large-project.zip',
          mimeType: 'application/zip',
          buffer,
        },
      },
    }
  )
  const body = await response.json().catch(() => null)
  if (response.status() !== 200 || !body?.project_id) {
    throw new Error(
      `large project upload failed: ${response.status()} ${JSON.stringify(body)}`
    )
  }
  return removeLater(owner, body.project_id)
}

const reportMetric = (mode, label, valueMs, limit, extra = '') => {
  const rounded = Math.round(valueMs)
  const tail = extra ? `, ${extra}` : ''
  console.log(
    `METRIC ${mode} ${label}: ${rounded} ms (limit ${limit.max} ms)${tail}`
  )
  check(
    `${mode}: ${label}`,
    valueMs <= limit.max,
    `${rounded} ms, limit ${limit.max} ms (${limit.why})${tail}`
  )
}

async function waitUntilTypeable(page, isVisual) {
  await page.waitForFunction(
    expectParsed => {
      const content = document.querySelector('.cm-content')
      if (!content || content.getAttribute('contenteditable') !== 'true') {
        return false
      }
      if (!content.cmView?.view) {
        return false
      }
      if (expectParsed) {
        return document.querySelector('.cm-editor.ol-cm-parsed') !== null
      }
      return true
    },
    isVisual,
    { timeout: 60000 }
  )
}

async function placeCursorInProse(page) {
  await page.evaluate(() => {
    const { view } = document.querySelector('.cm-content').cmView
    const text = view.state.doc.toString()
    const mid = Math.floor(text.length / 2)
    const idx = text.indexOf('This paragraph discusses model', mid)
    const pos = idx === -1 ? mid : idx + 'This paragraph discusses '.length
    view.focus()
    view.dispatch({
      selection: { anchor: pos },
      scrollIntoView: true,
    })
  })
  await page.waitForTimeout(300)
}

async function measureTypingPause(page) {
  await placeCursorInProse(page)
  await page.evaluate(() => {
    const stats = {
      longTasks: [],
      events: [],
      observers: [],
    }
    try {
      const longTaskObserver = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          stats.longTasks.push(entry.duration)
        }
      })
      longTaskObserver.observe({ type: 'longtask', buffered: false })
      stats.observers.push(longTaskObserver)
    } catch {
      // ignore if unsupported
    }
    try {
      const eventObserver = new PerformanceObserver(list => {
        for (const entry of list.getEntries()) {
          if (
            entry.name === 'keydown' ||
            entry.name === 'beforeinput' ||
            entry.name === 'input' ||
            entry.name === 'keyup'
          ) {
            stats.events.push(entry.duration)
          }
        }
      })
      eventObserver.observe({
        type: 'event',
        buffered: false,
        durationThreshold: 0,
      })
      stats.observers.push(eventObserver)
    } catch {
      // ignore if unsupported
    }
    window.__largeCheckStats = stats
  })

  await page.keyboard.type('a'.repeat(200), { delay: 10 })
  await page.waitForTimeout(400)

  return page.evaluate(() => {
    const stats = window.__largeCheckStats
    for (const observer of stats.observers) {
      if (typeof observer.takeRecords === 'function') {
        for (const entry of observer.takeRecords()) {
          if (entry.entryType === 'longtask') {
            stats.longTasks.push(entry.duration)
          } else if (
            entry.entryType === 'event' &&
            (entry.name === 'keydown' ||
              entry.name === 'beforeinput' ||
              entry.name === 'input' ||
              entry.name === 'keyup')
          ) {
            stats.events.push(entry.duration)
          }
        }
      }
      observer.disconnect()
    }
    delete window.__largeCheckStats
    const longestLongTask = stats.longTasks.length
      ? Math.max(...stats.longTasks)
      : 0
    const longestEvent = stats.events.length ? Math.max(...stats.events) : 0
    return {
      longestLongTask,
      longTaskCount: stats.longTasks.length,
      longestEvent,
      eventCount: stats.events.length,
      longestPause: Math.max(longestLongTask, longestEvent),
    }
  })
}

async function measureScroll(page) {
  return page.evaluate(
    () =>
      new Promise(resolve => {
        const scroller =
          document.querySelector('.cm-content').cmView.view.scrollDOM
        scroller.scrollTop = 0
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            const start = performance.now()
            const steps = 20
            let stepIndex = 0
            const tick = () => {
              stepIndex++
              const nextTarget = Math.max(
                0,
                scroller.scrollHeight - scroller.clientHeight
              )
              scroller.scrollTop = Math.round((nextTarget * stepIndex) / steps)
              if (stepIndex < steps) {
                requestAnimationFrame(tick)
              } else {
                requestAnimationFrame(() => {
                  resolve({
                    ms: performance.now() - start,
                    scrollTop: Math.round(scroller.scrollTop),
                    maxScroll: Math.round(
                      Math.max(0, scroller.scrollHeight - scroller.clientHeight)
                    ),
                  })
                })
              }
            }
            requestAnimationFrame(tick)
          })
        })
      })
  )
}

async function measureFileSearch(page) {
  await page.evaluate(() => {
    document.querySelector('.cm-content').cmView.view.focus()
  })
  await page.keyboard.press('Control+f')
  const input = page.locator('.ol-cm-search-form [main-field]')
  await input.waitFor({ timeout: 10000 })
  const start = Date.now()
  await input.fill(MAIN_NEEDLE)
  await page.waitForFunction(
    needle => {
      const pos = document.querySelector('.ol-cm-search-form-position')
      const { view } = document.querySelector('.cm-content').cmView
      const { from, to } = view.state.selection.main
      return (
        pos?.textContent?.includes('1 of 1') &&
        view.state.sliceDoc(from, to) === needle
      )
    },
    MAIN_NEEDLE,
    { timeout: 15000 }
  )
  const ms = Date.now() - start
  await page.keyboard.press('Escape')
  return ms
}

async function measureProjectSearch(page) {
  await page.keyboard.press('Control+Shift+f')
  const input = page.locator('#full-project-search input[name="search"]')
  await input.waitFor({ timeout: 15000 })
  await input.fill(SMALL_NEEDLE)
  const start = Date.now()
  await page.locator('#full-project-search button[type="submit"]').click()
  await page.waitForFunction(
    () => {
      const matches = document.querySelector('.matched-files')
      return matches?.textContent?.includes('note-150.tex') ?? false
    },
    null,
    { timeout: 45000 }
  )
  return Date.now() - start
}

async function measureOutlineFollow(page, headingText) {
  const toggleButton = page.locator('.outline-header-expand-collapse-btn')
  if (!(await toggleButton.isVisible().catch(() => false))) {
    await page.locator('#ide-rail-tabs-tab-file-tree').click()
    await toggleButton.waitFor({ timeout: 10000 })
  }
  const outlineBody = page.locator('.outline-pane .outline-body')
  if (!(await outlineBody.isVisible().catch(() => false))) {
    await toggleButton.click()
    await outlineBody.waitFor({ timeout: 10000 })
  }
  await page.locator('.outline-item-link').first().waitFor({ timeout: 15000 })
  const start = Date.now()
  await page.evaluate(heading => {
    const { view } = document.querySelector('.cm-content').cmView
    const docText = view.state.doc.toString()
    const marker = '\\end{document}'
    const at = docText.lastIndexOf(marker)
    const insertAt = at === -1 ? docText.length : at
    view.dispatch({
      changes: { from: insertAt, insert: `\n\\section{${heading}}\n` },
      selection: { anchor: insertAt + 1 },
      userEvent: 'input',
    })
  }, headingText)
  await page
    .locator('.outline-item-link', { hasText: headingText })
    .first()
    .waitFor({ timeout: 15000 })
  return Date.now() - start
}

async function runMode(page, id, mode, index) {
  const isVisual = mode === 'Visual'
  await step(page, `${mode}: open and measure`, async () => {
    const openStart = Date.now()
    await page.goto(`${base}/project/${id}`)
    await page.locator('.cm-content').first().waitFor({ timeout: 45000 })
    const toggle = page.locator('.toggle-switch-label:visible', {
      hasText: mode,
    })
    await toggle.click()
    await waitUntilTypeable(page, isVisual)
    const openMs = Date.now() - openStart
    reportMetric(
      mode,
      'time until text can be typed in',
      openMs,
      LIMITS.typeableMs
    )
    await shot(page, `large-${mode}-open`)

    const typing = await measureTypingPause(page)
    reportMetric(
      mode,
      'longest pause while typing 200 letters',
      typing.longestPause,
      LIMITS.longestPauseMs,
      `longtask=${Math.round(typing.longestLongTask)}ms (${typing.longTaskCount}), event=${Math.round(typing.longestEvent)}ms (${typing.eventCount})`
    )

    const scroll = await measureScroll(page)
    reportMetric(
      mode,
      'scroll from top to end',
      scroll.ms,
      LIMITS.scrollMs,
      `reached ${scroll.scrollTop}/${scroll.maxScroll}`
    )

    const fileSearchMs = await measureFileSearch(page)
    reportMetric(mode, 'search in the file', fileSearchMs, LIMITS.fileSearchMs)

    const heading = `${OUTLINE_HEADING}${mode}${index}`
    const outlineMs = await measureOutlineFollow(page, heading)
    reportMetric(mode, 'outline follows an edit', outlineMs, LIMITS.outlineMs)

    const projectSearchMs = await measureProjectSearch(page)
    reportMetric(
      mode,
      'search in the whole project',
      projectSearchMs,
      LIMITS.projectSearchMs
    )
    await shot(page, `large-${mode}-done`)
  })
}

await run({ accounts: ['owner'] }, async ({ owner }) => {
  const { page } = owner
  const id = await uploadLargeProject(owner)
  check('large project created', true, id)
  await runMode(page, id, 'Code', 1)
  await runMode(page, id, 'Visual', 2)
})
