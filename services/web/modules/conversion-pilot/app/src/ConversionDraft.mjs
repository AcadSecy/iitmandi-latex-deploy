// Turns the worker's result (worker/convert.py) into an editable LaTeX draft
// with notes for every page (#144).
//
// The draft uses ordinary LaTeX: sections, lists, tables, equations and
// figures. Nothing is dropped silently. A figure, or anything that could not
// be read with confidence, is shown as it is in the original, by clipping that
// part of the page from the original PDF, which is in the project as well.
//
// It compiles with pdfLaTeX, or with XeLaTeX when it holds Hindi or another
// script that pdfLaTeX cannot set; the first line then says so, and the
// compile service follows it (services/clsi/app/js/EngineDetector.js).
//
// The result comes from a container that read an untrusted file, so every
// value is checked here before it is used.

import {
  SCRIPTS,
  checkFormula,
  escapeCharacters,
  newFindings,
} from './DraftText.mjs'

const MAX_BLOCKS = 4000 // on one page
const MAX_TEXT = 200_000 // characters in one run
const SECTIONS = ['section', 'subsection', 'subsubsection']
const TEXT_WIDTH = 453 // points between 2.5 cm margins on A4
const ALIGN_PREFIX = {
  l: '>{\\raggedright\\arraybackslash}',
  c: '>{\\centering\\arraybackslash}',
  r: '>{\\raggedleft\\arraybackslash}',
}

// --------------------------------------------------------------------------
// Reading the worker's answer

const isNumber = value => typeof value === 'number' && Number.isFinite(value)

function readBox(value, [width, height]) {
  if (!Array.isArray(value) || value.length !== 4 || !value.every(isNumber))
    return null
  const [x0, y0, x1, y1] = value
  const box = [
    Math.max(0, x0),
    Math.max(0, y0),
    Math.min(width, x1),
    Math.min(height, y1),
  ]
  return box[2] - box[0] >= 1 && box[3] - box[1] >= 1 ? box : null
}

function readRuns(value, size) {
  if (!Array.isArray(value)) return []
  return value.slice(0, 20_000).flatMap(run => {
    const cut = run?.cut && readBox(run.cut, size)
    if (cut) {
      const within = (number, most) =>
        isNumber(number) ? Math.min(most, Math.max(0, number)) : 0
      return [
        {
          formula: '',
          text: String(run.t ?? '').slice(0, 500),
          cut,
          width: within(run.width, 700),
          depth: within(run.depth, 100),
        },
      ]
    }
    if (typeof run?.m === 'string')
      return [
        {
          formula: run.m,
          text: String(run.t ?? ''),
          verified: Boolean(run.ok),
        },
      ]
    if (typeof run?.t !== 'string') return []
    if (run.br) return [{ text: ' ', newLine: true }]
    return [
      {
        text: run.t.slice(0, MAX_TEXT),
        bold: Boolean(run.b),
        italic: Boolean(run.i),
        mono: Boolean(run.tt),
        caps: Boolean(run.sc),
        sup: Boolean(run.sup),
        sub: Boolean(run.sub),
        lost: Boolean(run.lost),
      },
    ]
  })
}

const readLabel = value =>
  value && typeof value.number === 'string'
    ? { number: value.number.slice(0, 12) }
    : null

const TEXT_BLOCKS = new Set([
  'paragraph',
  'author',
  'heading',
  'item',
  'reference',
  'footnote',
])

/** One block with only the fields and types that are expected, or null */
function readBlock(block, size) {
  const type = block?.type
  if (TEXT_BLOCKS.has(type)) {
    const area = readBox(block.area, size)
    return {
      type,
      runs: readRuns(block.runs, size),
      area,
      continues: Boolean(block.continues),
      level: [0, 1, 2, 3].includes(block.level) ? block.level : 1,
      number:
        typeof block.number === 'string' ? block.number.slice(0, 20) : null,
      label: typeof block.label === 'string' ? block.label.slice(0, 20) : '',
      bullet: Boolean(block.bullet),
      x: isNumber(block.x) ? block.x : 0,
      mark: typeof block.mark === 'string' ? block.mark.slice(0, 6) : '',
    }
  }
  if (type === 'code') {
    const lines = Array.isArray(block.lines) ? block.lines.slice(0, 2000) : []
    return {
      type,
      lines: lines.map(line => String(line ?? '').slice(0, 1000)),
    }
  }
  if (['equation', 'figure', 'table', 'picture'].includes(type)) {
    const box = readBox(block.box, size)
    if (!box) return null
    const rows =
      Array.isArray(block.rows) && block.rows.length
        ? block.rows.slice(0, 200)
        : null
    return {
      type,
      box,
      whole: Boolean(block.whole),
      caption: readRuns(block.caption, size),
      label: readLabel(block.label),
      number:
        typeof block.number === 'string' ? block.number.slice(0, 20) : null,
      tex: Array.isArray(block.tex) ? block.tex.slice(0, 40) : null,
      verified: Boolean(block.verified),
      lined: Boolean(block.lined),
      rows: rows?.map(row =>
        Array.isArray(row)
          ? row.slice(0, 30).map(cell => readRuns(cell, size))
          : []
      ),
      ruled: new Set(
        Array.isArray(block.ruled) ? block.ruled.filter(Number.isInteger) : []
      ),
      walls: Boolean(block.walls),
      align: Array.isArray(block.align) ? block.align : [],
      joined: rows ? readJoined(block.joined, rows) : [],
      under: (Array.isArray(block.under) ? block.under : [])
        .slice(0, 200)
        .filter(
          line =>
            Array.isArray(line) &&
            line.length === 3 &&
            line.every(value => Number.isInteger(value) && value >= 0) &&
            line[1] <= line[2] &&
            line[2] < (rows?.[0]?.length ?? 0)
        ),
      widths:
        Array.isArray(block.widths) &&
        block.widths.length <= 30 &&
        block.widths.every(share => isNumber(share) && share > 0 && share <= 1)
          ? block.widths
          : null,
    }
  }
  return null
}

// The cells of a table that take up several rows or columns
function readJoined(value, rows) {
  if (!Array.isArray(value)) return []
  const columns = Math.max(...rows.map(row => row?.length ?? 0))
  return value.slice(0, 2000).flatMap(entry => {
    const numbers = Array.isArray(entry) ? entry.slice(0, 4) : []
    if (numbers.length < 4 || !numbers.every(Number.isInteger)) return []
    const [row, column, down, across] = numbers
    if (row < 0 || column < 0 || down < 1 || across < 1) return []
    if (row + down > rows.length || column + across > columns) return []
    return [{ row, column, down, across, align: entry[4] }]
  })
}

function readPages(result) {
  return (Array.isArray(result.pages) ? result.pages : [])
    .slice(0, 500)
    .map((page, index) => {
      const size =
        Array.isArray(page?.size) &&
        page.size.length === 2 &&
        page.size.every(value => isNumber(value) && value > 0)
          ? page.size
          : [595, 842]
      return {
        page: Number.isInteger(page?.page) ? page.page : index + 1,
        size,
        columns: page?.columns === 2 ? 2 : 1,
        // how far the original is turned anticlockwise to stand upright
        turn: [90, 180, 270].includes(page?.turn) ? page.turn : 0,
        hidden: Boolean(page?.hidden),
        route: ['text', 'ocr', 'handwriting', 'picture', 'blank'].includes(
          page?.route
        )
          ? page.route
          : 'text',
        notes: (Array.isArray(page?.notes) ? page.notes : []).slice(0, 50),
        blocks: (Array.isArray(page?.blocks) ? page.blocks : [])
          .slice(0, MAX_BLOCKS)
          .map(block => readBlock(block, size))
          .filter(Boolean),
      }
    })
}

// --------------------------------------------------------------------------
// Numbers that LaTeX counts by itself

const ROMAN = [
  'I',
  'II',
  'III',
  'IV',
  'V',
  'VI',
  'VII',
  'VIII',
  'IX',
  'X',
  'XI',
  'XII',
  'XIII',
  'XIV',
  'XV',
  'XVI',
  'XVII',
  'XVIII',
  'XIX',
  'XX',
]

/** How the headings are numbered, or null when LaTeX would count differently */
function headingScheme(headings) {
  const numbered = headings.filter(heading => heading.number)
  if (!numbered.length) return null
  const clean = heading => heading.number.replace(/[.:)]+$/, '').trim()
  const schemes = [
    { top: String, second: (a, b) => `${a}.${b}`, setup: [] },
    {
      top: n => ROMAN[n - 1],
      second: (_a, b) => String.fromCharCode(64 + b),
      setup: [
        '\\renewcommand{\\thesection}{\\Roman{section}}',
        '\\renewcommand{\\thesubsection}{\\Alph{subsection}}',
      ],
    },
  ]
  for (const scheme of schemes) {
    const counters = [0, 0, 0]
    const fits = numbered.every(heading => {
      const level = heading.level - 1
      if (level < 0) return false
      counters[level]++
      counters.fill(0, level + 1)
      const expected =
        level === 0
          ? scheme.top(counters[0])
          : level === 1
            ? scheme.second(counters[0], counters[1])
            : scheme.setup.length
              ? null
              : counters.join('.')
      return clean(heading) === expected
    })
    if (fits) return scheme
  }
  return null
}

const upright = page =>
  page?.turn % 180 ? [page.size[1], page.size[0]] : page?.size

const inOrder = numbers =>
  numbers.length > 0 &&
  numbers.every((number, index) => number === String(index + 1))

// --------------------------------------------------------------------------
// The draft

class DraftBuilder {
  constructor(result, { fileName, appName, forWord = false }) {
    // The draft is only read by services/clsi/pandoc/export.lua, which makes a
    // Word file of it and typesets each `partoforiginal` as a picture
    this.forWord = forWord
    this.kind = result.kind === 'image' ? 'image' : 'pdf'
    this.original =
      this.kind === 'pdf'
        ? 'original.pdf'
        : `original.${result.format === 'jpeg' ? 'jpg' : 'png'}`
    this.bodySize = isNumber(result.body) ? result.body : 10
    this.fileName = fileName
    this.appName = appName
    this.pages = readPages(result)
    this.found = newFindings()
    this.packages = new Set()
    this.uses = new Set()
    this.hasContent = false
    this.lists = []
    this.counters = { figure: 0, table: 0 }
    this.gathered = new Set() // equations that were set with the one before them

    const all = this.pages.flatMap(page => page.blocks)
    this.scheme = headingScheme(
      all.filter(block => block.type === 'heading' && block.level > 0)
    )
    const references = all.filter(block => block.type === 'reference')
    this.countedReferences = inOrder(references.map(block => block.label))
    this.referenceCount = this.countedReferences ? references.length : 0
    // Unverified equations in Word mode become centered pictures, which do not
    // advance the equation counter, so keep explicit tags on verified ones
    this.countedEquations =
      !this.forWord &&
      inOrder(
        all
          .filter(block => block.type === 'equation' && block.number)
          .map(block => block.number)
      )
  }

  // -- inline

  text(value) {
    // Word has fonts for characters that LaTeX cannot set, such as emoji
    return escapeCharacters(value, this.found, { keepAll: this.forWord })
  }

  runs(runs, { page, plain = false, footnotes = true, single = false } = {}) {
    let tex = ''
    for (const run of runs) {
      if (run.cut) {
        if (page) {
          tex += this.clipInLine(run, page)
          page.unsure++
        } else {
          tex += this.text(run.text)
        }
        continue
      }
      if (run.formula !== undefined) {
        if (checkFormula(run.formula)) {
          tex += this.text(run.text || '?')
          if (page) page.lost++
        } else {
          tex += `$${this.formula(run.formula)}$`
          if (!run.verified && page) page.guessed++
        }
        continue
      }
      if (run.newLine) {
        tex = `${tex.trimEnd()}\\newline `
        continue
      }
      if (run.lost && page) page.lost++
      const note =
        footnotes && run.sup && page && this.footnoteFor(run.text, page)
      if (note) {
        tex = tex.trimEnd() + note
        continue
      }
      tex += this.styled(run, plain)
    }
    const result = tex.replace(/ {2,}/g, ' ')
    return single ? singleLine(result) : result
  }

  styled(run, plain) {
    const [, before, inner, after] = /^(\s*)([\s\S]*?)(\s*)$/.exec(run.text)
    if (!inner) return run.text ? ' ' : ''
    const wrapped =
      run.mono ||
      run.caps ||
      run.italic ||
      (run.bold && !plain) ||
      run.sup ||
      run.sub
    let tex = wrapped ? singleLine(this.text(inner)) : this.text(inner)
    if (this.referenceCount && !run.mono) tex = this.citations(tex)
    if (run.mono) tex = `\\texttt{${tex}}`
    if (run.caps) tex = `\\textsc{${tex}}`
    if (run.italic) tex = `\\textit{${tex}}`
    if (run.bold && !plain) tex = `\\textbf{${tex}}`
    if (run.sup) tex = `\\textsuperscript{${tex}}`
    if (run.sub) tex = `\\textsubscript{${tex}}`
    return (before && ' ') + tex + (after && ' ')
  }

  // [3] and [1, 4] become \cite when the draft has those references
  citations(tex) {
    return tex.replace(/\[(\d{1,3}(?:\s*,\s*\d{1,3})*)\]/g, (whole, list) => {
      const numbers = list.split(',').map(Number)
      return numbers.every(
        number => number >= 1 && number <= this.referenceCount
      )
        ? `\\cite{${numbers.map(number => `ref${number}`).join(',')}}`
        : whole
    })
  }

  footnoteFor(text, page) {
    const mark = text.trim()
    if (!mark) return null
    const note = page.footnotes.find(item => !item.used && item.mark === mark)
    if (!note) return null
    note.used = true
    return `\\footnote{${this.runs(note.runs)}}`
  }

  formula(tex) {
    if (tex.includes('\\mathscr')) this.packages.add('mathrsfs')
    return tex.trim()
  }

  // -- parts of the original

  /** A part of a page, never wider than the text */
  clip(box, page, size = null) {
    if (page.hidden) return this.missing(page)
    return this.asPicture(this.includePart(box, page, size))
  }

  asPicture(tex) {
    return this.forWord
      ? `\\begin{partoforiginal}${tex}\\end{partoforiginal}`
      : tex
  }

  includePart(box, page, size) {
    if (page.hidden) return this.missing(page)
    const [x0, y0, x1, y1] = box
    const width = page.turn % 180 ? y1 - y0 : x1 - x0
    const angle = page.turn ? `,angle=${page.turn}` : ''
    const limit = size
      ? `,${size}`
      : width > TEXT_WIDTH * 0.95
        ? ',width=\\linewidth'
        : ''
    if (this.kind === 'image') {
      // A photo's size in points depends on its resolution, so the part is
      // given as shares of the width and height
      this.packages.add('adjustbox')
      const [w, h] = page.size
      const share = value => Math.max(0, value).toFixed(4)
      return (
        `\\adjustbox{trim={${share(x0 / w)}\\width} {${share(1 - y1 / h)}\\height} {${share(1 - x1 / w)}\\width} {${share(y0 / h)}\\height},` +
        `clip${angle},${size ?? `width=${(Math.min(1, width / (page.turn % 180 ? h : w)) || 1).toFixed(2)}\\linewidth`}}{\\includegraphics{${this.original}}}`
      )
    }
    const height = page.size[1]
    const numbers = [x0, height - y1, x1, height - y0].map(value =>
      Math.round(Math.max(0, value))
    )
    return `\\includegraphics[page=${page.page},viewport=${numbers.join(' ')},clip${angle}${limit}]{${this.original}}`
  }

  /** The same inside a line of text, at the size it has in the original */
  clipInLine({ cut, width, depth }, page) {
    const size = `width=${Math.max(1, width).toFixed(1)}pt`
    const picture = this.clip(cut, page, size)
    if (this.forWord) return picture // Word has no such shift
    // A turned picture hangs below the line
    return `\\raisebox{-${depth.toFixed(1)}pt}{${page.turn ? `\\raisebox{\\depth}{${picture}}` : picture}}`
  }

  /** For a page of a damaged file that LaTeX cannot show */
  missing(page) {
    return `\\fbox{See page ${page.page} of \\texttt{${this.original}}}`
  }

  wholePage(page) {
    if (page.hidden) return this.missing(page)
    const which = this.kind === 'pdf' ? `page=${page.page},` : ''
    // A turned page hangs below the line, so that it has no height of its own
    const turn = page.turn
      ? `angle=${page.turn},width=\\linewidth,totalheight=`
      : 'width=\\linewidth,height='
    return this.asPicture(
      `\\includegraphics[${which}${turn}0.9\\textheight,keepaspectratio]{${this.original}}`
    )
  }

  // -- blocks

  build() {
    const views = []
    const body = []
    const front = this.frontMatter()
    for (const page of this.pages) {
      page.lost = 0
      page.guessed = 0
      page.footnotes = page.blocks.filter(block => block.type === 'footnote')
      page.unsure = 0
      page.pictures = 0
      page.unverified = 0
      const before = {
        unreadable: this.found.unreadable,
        unsupported: new Set(this.found.unsupported),
      }
      this.found.unsupported = new Set()
      const lines = []
      for (let index = 0; index < page.blocks.length; index++) {
        const block = page.blocks[index]
        if (front.taken.has(block) || block.type === 'footnote') continue
        lines.push(...this.closeLists(block, page), ...this.block(block, page))
        if (block.type !== 'picture') this.hasContent = true
      }
      for (const note of page.footnotes) {
        if (!note.used) {
          lines.push(
            `{\\footnotesize \\textsuperscript{${singleLine(this.text(note.mark))}} ${this.runs(note.runs)}\\par}`,
            ''
          )
        }
      }
      const notices = this.notices(page, before)
      for (const char of before.unsupported) this.found.unsupported.add(char)

      const comments = [
        `% ==== Page ${page.page} of ${this.pages.length} ====`,
        ...notices.map(item => comment(`Check: ${item.message}`)),
      ]
      const first = page.blocks.find(
        block => !front.taken.has(block) && block.type !== 'footnote'
      )
      if (first?.continues && lines.length) {
        // The paragraph goes on: an empty line would end it
        while (body.at(-1) === '') body.pop()
        body.push(...comments, ...lines)
      } else {
        if (body.length && body.at(-1) !== '') body.push('')
        body.push(...comments, '', ...lines)
      }
      views.push({
        page: page.page,
        route: page.route,
        preview: null,
        notices,
      })
    }
    body.push(...this.closeLists(null))
    const available =
      this.hasContent || this.pages.some(page => page.route === 'picture')
    return {
      available,
      reason: available ? null : 'no-content',
      draft: [...this.preamble(front), ...body, '\\end{document}', '']
        .join('\n')
        .replace(/\n{3,}/g, '\n\n'),
      original: this.original,
      engine: this.found.scripts.size ? 'xelatex' : 'pdflatex',
      pages: views,
    }
  }

  frontMatter() {
    const taken = new Set()
    const blocks = this.pages[0]?.blocks ?? []
    const title = blocks.filter(
      block => block.type === 'heading' && block.level === 0
    )
    const authors = blocks.filter(block => block.type === 'author')
    if (!title.length) return { taken, lines: [] }
    for (const block of [...title, ...authors]) taken.add(block)
    this.hasContent = true
    return {
      taken,
      lines: [
        `\\title{${title.map(block => afterBreak(this.runs(block.runs, { plain: true, single: true }).trim())).join(' \\\\ ')}}`,
        `\\author{${authors.map(block => afterBreak(this.runs(block.runs, { plain: true, single: true }).trim())).join(' \\\\\n  ')}}`,
        '\\date{}',
      ],
    }
  }

  preamble(front) {
    const scripts = SCRIPTS.filter(script =>
      this.found.scripts.has(script.name)
    )
    const size = this.bodySize < 10.45 ? 10 : this.bodySize < 11.5 ? 11 : 12
    const [width, height] = upright(this.pages[0]) ?? [595, 842]
    const landscape = width > height * 1.1
    const paper =
      Math.abs(Math.max(width, height) - 792) < 10 ? 'letterpaper' : 'a4paper'
    const name = this.fileName.replace(/[\r\n]+/g, ' ')
    const total = this.pages.length
    const lines = []
    if (scripts.length) lines.push('% !TEX program = xelatex')
    lines.push(
      comment(
        `Draft LaTeX made by ${this.appName} from "${name}" (${total} page${total === 1 ? '' : 's'}).\n` +
          `Compare it with the original before relying on it: ${this.original} is in this project.\n` +
          'Each page starts with a comment that says what to check on it.'
      ),
      `\\documentclass[${size}pt]{article}`,
      `\\usepackage[${paper},margin=2.5cm${landscape ? ',landscape' : ''}]{geometry}`
    )
    if (scripts.length) {
      lines.push('\\usepackage{fontspec}')
      const other = scripts.filter(script => script.name !== 'Cyrillic')
      if (other.length !== scripts.length)
        lines.push('\\setmainfont{Noto Serif}')
      if (other.length) lines.push(...switchFonts(other))
    } else {
      lines.push('\\usepackage[T1]{fontenc}', '\\usepackage{lmodern}')
    }
    lines.push('\\usepackage{amsmath,amssymb}', '\\usepackage{graphicx}')
    for (const extra of [
      'mathrsfs',
      'array',
      'booktabs',
      'multirow',
      'float',
      'adjustbox',
    ]) {
      if (this.packages.has(extra)) lines.push(`\\usepackage{${extra}}`)
    }
    if (this.scheme) lines.push(...this.scheme.setup)
    if (
      this.uses.has('\\unreadable') ||
      this.found.unreadable ||
      this.found.unsupported.size
    ) {
      lines.push(
        '% A character that could not be read or typeset is shown boxed.',
        '\\newcommand{\\unreadable}[1]{\\fbox{\\texttt{#1}}}'
      )
    }
    lines.push(...front.lines, '\\begin{document}')
    if (front.lines.length) lines.push('\\maketitle')
    lines.push('')
    return lines
  }

  block(block, page) {
    switch (block.type) {
      case 'heading':
        return this.heading(block, page)
      case 'author':
      case 'paragraph':
        return this.paragraph(block, page)
      case 'item':
        return [this.item(block, page)]
      case 'reference':
        return [this.reference(block, page)]
      case 'code':
        return this.code(block)
      case 'equation':
        return this.equation(block, page)
      case 'figure':
      case 'table':
        return this.float(block, page)
      case 'picture':
        return this.picture(block, page)
      default:
        return []
    }
  }

  heading(block, page) {
    const words = block.runs
      .map(run => run.text)
      .join('')
      .trim()
    if (
      /^(references|bibliography)$/i.test(words) &&
      this.nextIs(block, page, 'reference')
    ) {
      return [] // thebibliography prints its own heading
    }
    const runs = withoutCommonStyle(block.runs) // a heading has its own style
    const tex = this.runs(runs, {
      page,
      plain: true,
      footnotes: false,
      single: true,
    }).trim()
    if (
      /^abstract[.:]?$/i.test(words) &&
      this.nextIs(block, page, 'paragraph')
    ) {
      this.open({ type: 'abstract' })
      return ['\\begin{abstract}']
    }
    const command = SECTIONS[Math.min(2, Math.max(0, block.level - 1))]
    if (block.number && this.scheme) return [`\\${command}{${tex}}`, '']
    const number = block.number ? `${singleLine(this.text(block.number))} ` : ''
    return [`\\${command}*{${number}${tex}}`, '']
  }

  nextIs(block, page, type) {
    const following =
      page.blocks[page.blocks.indexOf(block) + 1] ??
      this.pages[this.pages.indexOf(page) + 1]?.blocks[0]
    return following?.type === type
  }

  paragraph(block, page) {
    // A paper's abstract can start in the line: 'Abstract. We study ...'
    const first = block.runs[0]
    const words = block.runs.map(run => run.text).join('')
    const lead = words.match(/^\s*abstract\s*[.:—–-]+\s*/i)
    if (lead && (first.bold || first.italic)) {
      const rest = dropText(block.runs, lead[0].length)
      const runs = rest.every(
        run => run.italic || run.bold || run.formula !== undefined
      )
        ? rest.map(run => ({ ...run, italic: false, bold: false }))
        : rest
      return [
        '\\begin{abstract}',
        this.runs(runs, { page }).trim(),
        '\\end{abstract}',
        '',
      ]
    }
    if (this.mostlyUnsupported(block) && block.area) {
      return this.picture({ box: block.area }, page)
    }
    const tex = this.runs(block.runs, { page }).trim()
    return tex ? [tex, ''] : []
  }

  mostlyUnsupported(block) {
    const found = newFindings()
    const text = block.runs
      .map(run => run.text ?? '')
      .join('')
      .replace(/\s/g, '')
    let bad = 0
    for (const char of text.slice(0, 4000)) {
      const before = found.unreadable + found.unsupported.size
      found.unsupported.clear()
      escapeCharacters(char, found)
      if (
        found.unreadable + found.unsupported.size > before - 0 ||
        found.unsupported.size
      )
        bad++
    }
    return text.length >= 6 && bad > 0.3 * text.length
  }

  // -- lists

  open(entry) {
    this.lists.push(entry)
  }

  end(entry) {
    if (entry.type === 'abstract') return '\\end{abstract}'
    if (entry.type === 'references') return '\\end{thebibliography}'
    return `\\end{${entry.type}}`
  }

  /** End the lists that do not go on with this block */
  closeLists(block, page) {
    const lines = []
    while (this.lists.length) {
      const last = this.lists.at(-1)
      if (block) {
        if (
          last.type === 'abstract' &&
          ['paragraph', 'item', 'equation'].includes(block.type)
        )
          break
        if (last.type === 'references' && block.type === 'reference') break
        if (
          ['itemize', 'enumerate'].includes(last.type) &&
          block.type === 'item'
        ) {
          const kind = block.bullet ? 'itemize' : 'enumerate'
          if (nextColumn(last, block, page)) {
            lines.push(this.end(this.lists.pop()))
            continue
          }
          if (block.x > last.x + 6) break // deeper
          if (Math.abs(block.x - last.x) <= 6 && kind === last.type) {
            if (kind === 'enumerate') {
              const style = enumerateStyle(block.label)
              if (
                (last.style && style && style !== last.style) ||
                (last.count >= 1 &&
                  style === last.style &&
                  isEnumerateStart(block.label))
              ) {
                lines.push(this.end(this.lists.pop()))
                continue
              }
            }
            break
          }
        }
      }
      lines.push(this.end(this.lists.pop()))
    }
    if (lines.length) lines.push('')
    return lines
  }

  item(block, page) {
    const kind = block.bullet ? 'itemize' : 'enumerate'
    const last = this.lists.at(-1)
    let start = ''
    const isList = last && ['itemize', 'enumerate'].includes(last.type)
    if (!isList || block.x > last.x + 6 || last.type !== kind) {
      if (
        this.lists.filter(list => ['itemize', 'enumerate'].includes(list.type))
          .length >= 4
      ) {
        return this.runs(block.runs, { page }).trim() + '\n'
      }
      start = `\\begin{${kind}}\n`
      this.open({
        type: kind,
        x: block.x,
        count: 0,
        page: page.page,
        style: kind === 'enumerate' ? enumerateStyle(block.label) : null,
      })
    }
    const list = this.lists.at(-1)
    list.count++
    const usual = ['.', '.', '.', '.'].map((dot, depth) => {
      const n = list.count
      return [
        `${n}.`,
        `(${String.fromCharCode(96 + n)})`,
        `${(ROMAN[n - 1] ?? '').toLowerCase()}.`,
        `${String.fromCharCode(64 + n)}.`,
      ][depth]
    })
    const depth =
      this.lists.filter(entry => entry.type === 'enumerate').length - 1
    const label =
      block.bullet || block.label === usual[depth]
        ? ''
        : `[${singleLine(this.text(block.label)).replace(/([[\]])/g, '{$1}')}]`
    const text = this.runs(block.runs, { page }).trim()
    // An item that starts with a bracket would be read as a label
    return `${start}\\item${label} ${text.startsWith('[') && !label ? '{}' : ''}${text}`
  }

  reference(block, page) {
    const start =
      this.lists.at(-1)?.type === 'references'
        ? ''
        : '\\begin{thebibliography}{99}\n'
    if (start) this.open({ type: 'references' })
    const key = `ref${block.label.replace(/[^A-Za-z0-9]/g, '')}`
    const label = this.countedReferences
      ? ''
      : `[${singleLine(this.text(block.label)).replace(/([[\]])/g, '{$1}')}]`
    return `${start}\\bibitem${label}{${key}} ${this.runs(block.runs, { page }).trim()}`
  }

  // -- formulas, code, tables and pictures

  // Equations with their '=' under each other, each with a number of its own or none
  alignedEquations(block, page) {
    const rows = []
    let at = page.blocks.indexOf(block)
    for (; page.blocks[at]?.type === 'equation'; at++) {
      const { tex, verified, lined, number } = page.blocks[at]
      if (rows.length && !lined) break
      if (!verified || !tex?.length || (number && tex.length > 1)) break
      if (tex.some(line => checkFormula(line))) break
      const split = tex.map(line => splitAtRelation(this.formula(line)))
      if (!split.every(Boolean)) break
      split.forEach(([left, right]) =>
        rows.push({ left, right, number, block: page.blocks[at] })
      )
    }
    if (rows.length < 2 || rows[0].block === rows.at(-1).block) return null
    for (const row of rows) this.gathered.add(row.block)
    const star = this.countedEquations ? '' : '*'
    return [
      `\\begin{align${star}}`,
      rows
        .map(({ left, right, number }) => {
          const label = number
            ? star && ` \\tag{${singleLine(this.text(number))}}`
            : star
              ? ''
              : ' \\nonumber'
          return `${afterBreak(left)}&${right}${label}`
        })
        .join(' \\\\\n'),
      `\\end{align${star}}`,
      '',
    ]
  }

  equation(block, page) {
    if (this.gathered.has(block)) return []
    const aligned = this.alignedEquations(block, page)
    if (aligned) return aligned
    const number = block.number
    const tag =
      number && !this.countedEquations
        ? `\\tag{${singleLine(this.text(number))}}`
        : ''
    const star = number && this.countedEquations ? '' : '*'
    const lines =
      block.tex?.length && block.tex.every(line => !checkFormula(line))
        ? block.tex.map(line => this.formula(line))
        : null
    if (lines && block.verified) {
      if (lines.length === 1)
        return [
          `\\begin{equation${star}}${tag}`,
          lines[0],
          `\\end{equation${star}}`,
          '',
        ]
      const split = lines.map(splitAtRelation)
      const aligned = split.every(Boolean)
      const environment = aligned ? 'aligned' : 'gathered'
      const rows = aligned ? split.map(([a, b]) => `${a}&${b}`) : lines
      return [
        `\\begin{equation${star}}${tag}`,
        `\\begin{${environment}}[c]`, // so that a first row that begins with a bracket is not taken for an option
        rows
          .map((row, index) => (index ? afterBreak(row) : row))
          .join(' \\\\\n'),
        `\\end{${environment}}`,
        `\\end{equation${star}}`,
        '',
      ]
    }
    page.unverified++
    if (this.forWord) {
      const label = number ? ` (${this.text(number)})` : ''
      return [
        '\\begin{center}',
        this.clip(block.box, page) + label,
        '\\end{center}',
        '',
      ]
    }
    const reading = lines
      ? [
          comment(
            `The formula as it was read, which does not look exactly like the original:\n${lines.join(' \\\\\n')}`
          ),
        ]
      : []
    return [
      ...reading,
      `\\begin{equation${star}}${tag}`,
      `\\vcenter{\\hbox{${this.clip(block.box, page)}}}`,
      `\\end{equation${star}}`,
      '',
    ]
  }

  code(block) {
    const lines = block.lines.map(line =>
      [...line.normalize('NFC')]
        .map(char => {
          const code = char.codePointAt(0)
          if (code >= 0x20 && code < 0x7f) return char
          const plain = {
            '‘': "'",
            '’': "'",
            '“': '"',
            '”': '"',
            '–': '-',
            '—': '-',
            '−': '-',
            '\u00a0': ' ',
          }[char]
          if (plain) return plain
          const found = newFindings()
          escapeCharacters(char, found, { keepAll: this.forWord })
          if (found.unreadable || found.unsupported.size) return '?'
          return code > 0xff && !this.forWord ? '?' : char
        })
        .join('')
        // Nothing in the listing may end it
        .replaceAll('\\end{verbatim}', '\\end {verbatim}')
        .trimEnd()
    )
    return ['\\begin{verbatim}', ...lines, '\\end{verbatim}', '']
  }

  float(block, page) {
    const kind = block.type
    const rows = kind === 'table' ? this.tabular(block, page) : null
    const content = rows ?? [this.clip(block.box, page)]
    if (!rows) page.pictures++
    if (!block.label && !block.caption.length) {
      return ['\\begin{center}', ...content, '\\end{center}', '']
    }
    this.packages.add('float')
    const caption = [
      `\\caption{${this.runs(withoutCommonStyle(block.caption), { page, footnotes: false, single: true }).trim()}}`,
    ]
    const number = block.label?.number
    const counted = Number(number)
    const setup = []
    if (Number.isInteger(counted) && counted > 0) {
      if (counted !== this.counters[kind] + 1)
        setup.push(`\\setcounter{${kind}}{${counted - 1}}`)
      this.counters[kind] = counted
    } else if (number) {
      setup.push(
        `\\renewcommand{\\the${kind}}{${singleLine(this.text(number))}}`
      )
    }
    const inside = [
      ...setup.filter(line => line.startsWith('\\renew')),
      '\\centering',
    ]
    return [
      ...setup.filter(line => line.startsWith('\\set')),
      `\\begin{${kind}}[H]`,
      ...inside,
      ...(kind === 'table'
        ? [...caption, ...content]
        : [...content, ...caption]),
      `\\end{${kind}}`,
      '',
    ]
  }

  tabular(block, page) {
    if (!block.rows) return null
    const columns = Math.max(...block.rows.map(row => row.length))
    if (!columns) return null
    const cells = block.rows.map(row =>
      row.map(cell =>
        this.runs(cell, { page, footnotes: false, single: true }).trim()
      )
    )
    const align = Array.from({ length: columns }, (_, index) =>
      ['l', 'r', 'c'].includes(block.align[index]) ? block.align[index] : 'l'
    )
    const shares = this.columnWidths(block, columns)
    const wide = !shares && block.box[2] - block.box[0] > TEXT_WIDTH * 0.85
    const wall = block.walls ? '|' : ''
    if (shares && !this.forWord) this.packages.add('array')
    const letters = align.map((side, index) => {
      if (!shares) return side
      if (this.forWord) return `p{${shares[index]}\\linewidth}`
      return `${ALIGN_PREFIX[side]}p{${shares[index]}\\linewidth}`
    })
    const first = cells.find(row => row.length)
    if (block.walls && this.forWord && first) {
      // Pandoc forgets the lines of a table, and how wide columns are set.
      // services/clsi/pandoc/export.lua adds both again
      first[0] = `\\ruledtable{${align.join('')}}{}${first[0]}`
    }
    const covered = this.joinCells(block, cells, { align, shares, wall })
    const lines = []
    const rule = index => {
      // Not through cells that go on below
      const free = []
      for (let column = 0; column < columns; column++) {
        if (covered.has(`${index},${column}`)) continue
        const last = free.at(-1)
        if (last && last[1] === column) last[1]++
        else free.push([column, column + 1])
      }
      if (free.length === 1 && free[0][1] - free[0][0] === columns)
        return block.walls ? '\\hline' : '\\midrule'
      return free
        .map(([from, to]) =>
          block.walls
            ? `\\cline{${from + 1}-${to}}`
            : `\\cmidrule{${from + 1}-${to}}`
        )
        .join(' ')
    }
    const print = row =>
      `${afterBreak(row.filter(cell => cell !== null).join(' & '))} \\\\`
    if (block.walls) {
      lines.push(`\\begin{tabular}{|${letters.join('|')}|}`, '\\hline')
      cells.forEach((row, index) => {
        lines.push(print(row))
        if (index + 1 < cells.length && block.ruled.has(index + 1))
          lines.push(rule(index + 1))
      })
      lines.push('\\hline', '\\end{tabular}')
    } else {
      this.packages.add('booktabs')
      lines.push(`\\begin{tabular}{${letters.join('')}}`, '\\toprule')
      cells.forEach((row, index) => {
        if (index && block.ruled.has(index)) lines.push(rule(index))
        const short = (this.forWord ? [] : block.under)
          .filter(line => line[0] === index)
          .map(([, from, to]) => `\\cmidrule(lr){${from + 1}-${to + 1}}`)
        if (short.length) lines.push(short.join(' '))
        // A bracket at the start of a row would be read as an option of the \\ before it
        lines.push(print(row))
      })
      lines.push('\\bottomrule', '\\end{tabular}')
    }
    if (!wide) return lines
    this.packages.add('adjustbox')
    return [
      '\\begin{adjustbox}{max width=\\linewidth}',
      ...lines,
      '\\end{adjustbox}',
    ]
  }

  // The widths of columns whose text goes on over several lines, in shares of
  // the line, or null when every cell fits on one line. Word gets them always,
  // or it makes all columns equally wide
  columnWidths(block, columns) {
    if (block.widths?.length !== columns) return null
    const texts = block.rows.map(row =>
      row.map(cell => cell.map(run => run.text ?? '').join(''))
    )
    const joined = new Set(
      block.joined
        .filter(cell => cell.across > 1)
        .map(cell => `${cell.row},${cell.column}`)
    )
    // The longest text of each column, and its longest word
    const longest = Array.from({ length: columns }, () => [1, 1])
    texts.forEach((row, index) => {
      row.forEach((text, column) => {
        if (joined.has(`${index},${column}`)) return
        // Capitals and digits are wider than small letters
        const words = text
          .split(/[\s–—/-]+/)
          .map(word => word.length + word.replace(/[^A-Z0-9]/g, '').length / 4)
        longest[column][0] = Math.max(longest[column][0], text.length)
        longest[column][1] = Math.max(longest[column][1], ...words)
      })
    })
    const breaks = block.rows.some(row =>
      row.some(cell => cell.some(run => run.newLine))
    )
    const letter = this.forWord ? 6.5 : 5
    const space = 13 // beside the text of a column
    const natural = longest.reduce(
      (sum, [all]) => sum + all * letter + space,
      0
    )
    if (!this.forWord && !breaks && natural < TEXT_WIDTH) return null
    const most = this.forWord ? 1 : 1 - (columns * space) / TEXT_WIDTH
    const table = Math.min(1, (block.box[2] - block.box[0]) / TEXT_WIDTH)
    const total =
      most *
      (this.forWord
        ? Math.max(table, Math.min(1, natural / TEXT_WIDTH))
        : table)
    // No column is narrower than its longest word. The others make room
    const least = longest.map(([, word]) =>
      Math.min(
        (2 * total) / columns,
        (word * letter * 1.1 + (this.forWord ? space : 0)) / TEXT_WIDTH
      )
    )
    const widthSum = block.widths.reduce((sum, share) => sum + share, 0)
    const shares = block.widths.map(share => (share / widthSum) * total)
    const lacking = shares.reduce(
      (sum, share, index) => sum + Math.max(0, least[index] - share),
      0
    )
    const spare = shares.reduce(
      (sum, share, index) => sum + Math.max(0, share - least[index]),
      0
    )
    const taken = spare ? Math.min(1, lacking / spare) : 0
    const raw = shares.map((share, index) =>
      share < least[index]
        ? least[index]
        : share - (share - least[index]) * taken
    )
    const floor = Math.min(0.02, total / columns)
    const clamped = raw.map(width => Math.max(floor, width))
    const totalWidth = clamped.reduce((sum, width) => sum + width, 0)
    const scale = totalWidth > total ? total / totalWidth : 1
    return clamped.map(width =>
      Math.max(0.001, Math.floor(width * scale * 1000) / 1000)
    )
  }

  // Put \multicolumn and \multirow around joined cells, and take away the cells
  // that they cover. The answer names the fields whose upper line is inside a cell.
  joinCells(block, cells, { align, shares, wall }) {
    const inside = new Set()
    for (const { row, column, down, across, align: own } of block.joined) {
      if (!block.rows[row]?.[column]) continue
      const valid = ['l', 'r', 'c'].includes(own)
      const side = valid ? own : 'l'
      const override = across === 1 && valid && side !== align[column]
      const plain = block.rows[row][column].map(run => run.text ?? '').join('')
      const width = shares
        ?.slice(column, column + across)
        .reduce((sum, share) => sum + share, 0.028 * (across - 1))
      // Text that is longer than the cell needs a width to go on in
      const wraps = Boolean(shares && plain.length * 5 > width * TEXT_WIDTH)
      let tex = cells[row][column]
      if (down > 1) {
        this.packages.add('multirow')
        if (tex)
          tex = `\\multirow{${down}}{${shares && across === 1 && (!override || wraps) ? '=' : '*'}}{${tex}}`
      }
      cells[row][column] = tex
      for (let r = row; r < row + down; r++) {
        for (let c = column; c < column + across; c++) {
          if (r > row) inside.add(`${r},${c}`)
          if (r > row || c > column) cells[r][c] = c > column ? null : ''
        }
        if (across === 1 && !override) continue
        const text = r === row ? tex : ''
        const letter = wraps
          ? `${override && !this.forWord ? ALIGN_PREFIX[side] : ''}p{${width.toFixed(3)}\\linewidth}`
          : side
        cells[r][column] =
          `\\multicolumn{${across}}{${column ? '' : wall}${letter}${wall}}{${text}}`
      }
    }
    return inside
  }

  picture(block, page) {
    page.pictures++
    if (block.whole) {
      return ['\\begin{center}', this.wholePage(page), '\\end{center}', '']
    }
    page.unsure++
    return ['\\begin{center}', this.clip(block.box, page), '\\end{center}', '']
  }

  // -- notes

  notices(page, before) {
    const notices = []
    const add = (code, message, extra = {}) =>
      notices.push({ code, page: page.page, message, ...extra })
    const has = code => page.notes.some(note => note?.code === code)
    const p = page.page
    const areas = count => (count === 1 ? 'One part' : `${count} parts`)
    if (has('page-as-picture')) {
      add(
        'page-as-picture',
        `The text of page ${p} could not be read, for example because it is handwritten or very faint. The page is shown as a picture.`
      )
    }
    if (has('damaged-page'))
      add(
        'damaged-page',
        `Page ${p} is damaged and could not be read or shown.`
      )
    if (has('cannot-show')) {
      add(
        'cannot-show',
        `Parts of page ${p} cannot be shown, because the original file is damaged. The draft says where they belong.`
      )
    }
    if (has('blank-page'))
      add('blank-page', `Page ${p} is empty in the original.`)
    if (has('no-time'))
      add(
        'no-time',
        `There was not enough time to read page ${p}. Convert a shorter part of the file to get its text.`
      )
    if (has('recognised') && page.route === 'ocr') {
      add(
        'recognised',
        `The text of page ${p} was read from a picture of the page. Check names, numbers and symbols letter by letter${this.forWord ? ', and what is a heading, a list or a new paragraph' : ''}.`
      )
    }
    if (page.route === 'handwriting') {
      add(
        'handwriting',
        `Page ${p} is handwritten. Check every word and every formula against the original.`
      )
    }
    if (has('turned')) add('turned', `Page ${p} was turned upright to read it.`)
    if (has('poor-text-layer'))
      add(
        'poor-text-layer',
        `Many characters of page ${p} may be wrong: neither its text nor a picture of it could be read well.`
      )
    if (page.unsure) {
      add(
        'unsure-areas',
        `${areas(page.unsure)} of page ${p} could not be read and ${page.unsure === 1 ? 'is' : 'are'} shown as in the original.`,
        { count: page.unsure }
      )
    }
    if (page.unverified) {
      const one = page.unverified === 1
      add(
        'formula-as-picture',
        `${one ? 'One formula' : `${page.unverified} formulas`} on page ${p} ${one ? 'is' : 'are'} shown as in the original, because ${one ? 'it' : 'they'} could not be ${this.forWord ? 'read' : 'turned into LaTeX'} with certainty.`,
        { count: page.unverified }
      )
    }
    if (page.lost) {
      add(
        'formula-as-text',
        `${page.lost === 1 ? 'One formula' : `${page.lost} formulas`} in the text of page ${p} could not be read. Their characters are there, without fractions or roots.`,
        { count: page.lost }
      )
    }
    if (page.guessed) {
      add(
        'formula-unsure',
        `${page.guessed === 1 ? 'One formula' : `${page.guessed} formulas`} in the text of page ${p} may be wrong. Compare them with the original.`,
        { count: page.guessed }
      )
    }
    const unreadable = this.found.unreadable - before.unreadable
    if (unreadable) {
      add(
        'unreadable-characters',
        `${unreadable} character(s) on page ${p} could not be read from the PDF and are shown as ${this.forWord ? '[?]' : 'a boxed question mark'}.`,
        { count: unreadable }
      )
    }
    if (this.found.unsupported.size) {
      const characters = [...this.found.unsupported].slice(0, 8).join(' ')
      add(
        'unsupported-characters',
        `Some characters on page ${p} cannot be typeset here and are shown as boxed codes: ${characters}`,
        { count: this.found.unsupported.size, characters }
      )
    }
    if (has('columns'))
      add(
        'columns',
        `Page ${p} has two columns. The ${this.forWord ? 'Word file' : 'draft'} has the left column first, then the right, in one column.`
      )
    if (has('sideways-text'))
      add(
        'sideways-text',
        `Page ${p} has text that runs sideways. It is left out.`
      )
    if (has('too-detailed'))
      add(
        'too-detailed',
        `Page ${p} is very detailed, and part of it may be missing.`
      )
    const underscores = page.notes.find(
      note => note?.code === 'check-underscores'
    )
    if (underscores) {
      const count =
        Number.isInteger(underscores.count) && underscores.count > 0
          ? Math.min(underscores.count, 10_000)
          : 0
      add(
        'check-underscores',
        `${count === 1 ? 'One short line' : count > 1 ? `${count} short lines` : 'Some short lines'} near text on page ${p} could not be decided as underscores or lines. Check names and blanks against the original.`,
        count ? { count } : {}
      )
    }
    const headings = page.notes.find(note => note?.code === 'check-headings')
    if (headings) {
      const count =
        Number.isInteger(headings.count) && headings.count > 0
          ? Math.min(headings.count, 10_000)
          : 0
      add(
        'check-headings',
        `${count === 1 ? 'One heading break' : count > 1 ? `${count} heading breaks` : 'Some heading breaks'} on page ${p} could not be decided with certainty. Check whether consecutive lines are one heading or two.`,
        count ? { count } : {}
      )
    }
    const captions = page.notes.find(note => note?.code === 'check-captions')
    if (captions) {
      const count =
        Number.isInteger(captions.count) && captions.count > 0
          ? Math.min(captions.count, 10_000)
          : 0
      add(
        'check-captions',
        `${count === 1 ? 'One caption break' : count > 1 ? `${count} caption breaks` : 'Some caption breaks'} on page ${p} could not be decided with certainty. Check whether the text after the caption belongs inside it.`,
        count ? { count } : {}
      )
    }
    const left = page.notes.find(note => note?.code === 'left-out')
    if (left)
      add(
        'left-out',
        `Left out as page number or running title: ${String(left.text ?? '').slice(0, 200)}`
      )
    return notices
  }
}

// The font of a script is chosen wherever its characters start, so that the
// text itself needs no commands
function switchFonts(scripts) {
  const hex = code => `"${code.toString(16).toUpperCase().padStart(4, '0')}`
  const lines = [
    '% Each script gets its own font by itself',
    '\\XeTeXinterchartokenstate=1',
  ]
  const families = scripts.map(script => ({
    ...script,
    family: `\\${script.name.toLowerCase()}font`,
    set: `\\${script.name.toLowerCase()}class`,
  }))
  families.forEach(({ name, font, family, set, from, to }, index) => {
    lines.push(
      `\\newfontfamily${family}[Script=${name}]{${font}}`,
      `\\newXeTeXintercharclass${set}`,
      `\\count255=${hex(from)} \\loop\\XeTeXcharclass\\count255=${set} \\ifnum\\count255<${hex(to)} \\advance\\count255 by 1 \\repeat`
    )
    if (index === 0) {
      const shared = [
        0x200c,
        0x200d,
        ...(name === 'Devanagari' ? [] : [0x0964, 0x0965]),
      ]
      lines.push(
        shared.map(code => `\\XeTeXcharclass${hex(code)}=${set}`).join(' ')
      )
    }
    lines.push(
      `\\XeTeXinterchartoks 0 ${set}={${family}} \\XeTeXinterchartoks 4095 ${set}={${family}}`,
      `\\XeTeXinterchartoks ${set} 0={\\rmfamily} \\XeTeXinterchartoks ${set} 4095={\\rmfamily}`
    )
    for (const other of families.slice(0, index)) {
      lines.push(
        `\\XeTeXinterchartoks ${other.set} ${set}={${family}} \\XeTeXinterchartoks ${set} ${other.set}={${other.family}}`
      )
    }
  })
  return lines
}

function comment(text) {
  return text
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f\u2028\u2029\u0085]/g, ' ')
    .split('\n')
    .map(line => `% ${line}`.trimEnd())
    .join('\n')
}

/** Drop bold, italic and small capitals where all of the text has them */
function withoutCommonStyle(runs) {
  const text = runs.filter(run => run.formula === undefined && run.text.trim())
  const common = Object.fromEntries(
    ['bold', 'italic', 'caps']
      .filter(style => text.length && text.every(run => run[style]))
      .map(style => [style, false])
  )
  return runs.map(run => ({ ...run, ...common }))
}

/** Runs without their first characters */
function dropText(runs, count) {
  const rest = []
  for (const run of runs) {
    const cut = Math.min(count, run.text.length)
    count -= cut
    if (cut < run.text.length || (cut === 0 && run.formula !== undefined))
      rest.push({ ...run, text: run.text.slice(cut) })
  }
  return rest
}

// Split 'a = b' before its first relation outside brackets and \left...\right, for aligned rows
function splitAtRelation(tex) {
  let depth = 0
  let delimDepth = 0
  for (let i = 0; i < tex.length; i++) {
    const char = tex[i]
    if (char === '\\') {
      const [command] = /^\\(?:[a-zA-Z]+|.)/.exec(tex.slice(i)) ?? ['\\']
      if (command === '\\begin') return null
      if (command === '\\left') delimDepth++
      else if (command === '\\right') {
        if (--delimDepth < 0) return null
      } else if (
        depth === 0 &&
        delimDepth === 0 &&
        [
          '\\le',
          '\\ge',
          '\\approx',
          '\\equiv',
          '\\in',
          '\\sim',
          '\\to',
          '\\neq',
          '\\ll',
          '\\gg',
        ].includes(command)
      ) {
        return [tex.slice(0, i), tex.slice(i)]
      }
      i += command.length - 1
      continue
    }
    if (char === '{') depth++
    if (char === '}') depth--
    if (
      depth === 0 &&
      delimDepth === 0 &&
      (char === '=' || char === '<' || char === '>')
    )
      return [tex.slice(0, i), tex.slice(i)]
  }
  return null
}

/** Collapse blank lines so non-long arguments and table cells never see \par */
const singleLine = text => text.replace(/\n\s*\n/g, ' ')

/** After a line break, LaTeX takes a bracket for an amount of space and a star for a part of the command */
const afterBreak = text =>
  /^\s*[[*]/.test(text) ? `{}${text.trimStart()}` : text

function enumerateStyle(label) {
  if (/^\d+\.$/.test(label)) return '1.'
  if (/^\d+\)$/.test(label)) return '1)'
  if (/^\(\d+\)$/.test(label)) return '(1)'
  if (/^\[\d+\]$/.test(label)) return '[1]'
  if (/^[\u0966-\u096f]+\.$/.test(label)) return 'dev.'
  if (/^[\u0966-\u096f]+\)$/.test(label)) return 'dev)'
  if (/^\([\u0966-\u096f]+\)$/.test(label)) return '(dev)'
  if (/^\[[\u0966-\u096f]+\]$/.test(label)) return '[dev]'
  if (/^[a-z]+\.$/.test(label)) return 'a.'
  if (/^[A-Z]+\.$/.test(label)) return 'A.'
  if (/^[a-z]+\)$/.test(label)) return 'a)'
  if (/^[A-Z]+\)$/.test(label)) return 'A)'
  if (/^\([a-z]+\)$/.test(label)) return '(a)'
  if (/^\([A-Z]+\)$/.test(label)) return '(A)'
  if (/^q\.?\s?\d+[.)]?$/i.test(label)) return 'Q1.'
  return null
}

const isEnumerateStart = label =>
  /^1[.)]$|^\(1\)$|^\[1\]$|^\u0967[.)]$|^\(\u0967\)$|^\[\u0967\]$|^[aA][.)]$|^\([aA]\)$|^q\.?\s?1[.)]?$/i.test(
    label
  )

const nextColumn = (last, block, page) =>
  page?.columns === 2 &&
  last.page === page.page &&
  last.x < upright(page)[0] / 2 &&
  block.x >= upright(page)[0] / 2

/**
 * @param {object} result the worker's JSON for a file it accepted
 * @param {{ fileName: string, appName: string, forWord?: boolean }} options
 */
export function buildDraft(result, options) {
  return new DraftBuilder(result, options).build()
}
