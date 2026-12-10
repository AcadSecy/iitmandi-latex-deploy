// Measures the spellchecker's word extraction, and the Hunspell check of the
// extracted words, on a generated long LaTeX source with URL-heavy lines.
//
// Run from services/web:
//   yarn node scripts/spelling/benchmark.js [--pages 130] [--runs 5] [--tex out.tex]
//
// --pages sets the number of blocks of body text, about 500 words each; a
// 300-line appendix of links and one pasted line of 300 links follow. With
// the default 130, pdflatex makes 181 pages of it, the links from page 146.
// --tex writes the generated source, so that can be checked. The Hunspell
// step needs the en_US dictionary from @overleaf/dictionaries and is skipped
// when it cannot be found.

process.env.NODE_ENV = process.env.NODE_ENV || 'test'
// Babel for the editor's TypeScript and a DOM for its modules, as in the
// frontend tests
require('../../test/frontend/bootstrap.js')

const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const minimist = require('minimist')
const { EditorState } = require('@codemirror/state')
const {
  LanguageSupport,
  ensureSyntaxTree,
  syntaxTree,
} = require('@codemirror/language')
const {
  LaTeXLanguage,
} = require('../../frontend/js/features/source-editor/languages/latex/latex-language')
const {
  getWordsFromLine,
} = require('../../frontend/js/features/source-editor/extensions/spelling/spellchecker')
const {
  getNormalTextSpansFromLine,
} = require('../../frontend/js/features/source-editor/utils/tree-query')
const {
  WORD_REGEX,
} = require('../../frontend/js/features/source-editor/extensions/spelling/helpers')

const argv = minimist(process.argv.slice(2))
const PAGES = Number(argv.pages || 130)
const RUNS = Number(argv.runs || 5)
// lines of source a check covers when the editor shows about one screen
const VIEWPORT_LINES = 50

// Deterministic pseudo-random numbers (mulberry32), so every run sees the
// same source
let seed = 48
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = list => list[Math.floor(random() * list.length)]

const VOCABULARY = (
  'the of and to in is that for are with as on be this by an from at which ' +
  'results method model data analysis section figure table equation value ' +
  'system process function approach study design energy surface structure ' +
  'temperature pressure measurement experiment sample error parameter ' +
  'network signal frequency response control power material distribution ' +
  'observed significant previous proposed different general shown given ' +
  'between however therefore because while although further also thus ' +
  'students campus thesis chapter laboratory institute research mountain'
).split(' ')
// a few common misspellings, so the dictionary has something to flag
const MISSPELLED = ['recieve', 'teh', 'seperate', 'occured', 'adress']

const sentence = () => {
  const words = []
  const length = 10 + Math.floor(random() * 12)
  for (let i = 0; i < length; i++) {
    words.push(random() < 0.01 ? pick(MISSPELLED) : pick(VOCABULARY))
  }
  if (random() < 0.3)
    words.splice(3, 0, `\\cite{ref${Math.floor(random() * 400)}}`)
  if (random() < 0.2) words.splice(5, 0, `$x_{${Math.floor(random() * 9)}}^2$`)
  if (random() < 0.15)
    words.splice(2, 0, `\\ref{fig:result${Math.floor(random() * 99)}}`)
  if (random() < 0.1) words.splice(4, 0, '\\texttt{run\\_model}')
  words[0] = words[0][0].toUpperCase() + words[0].slice(1)
  return words.join(' ') + '.'
}

const url = () =>
  pick(['https://', 'http://', 'www.']) +
  pick(['data', 'docs', 'arxiv', 'library', 'lab']) +
  `.example${Math.floor(random() * 50)}.org/` +
  pick(['dataset', 'paper', 'v2/records', 'abs/2401.0']) +
  Math.floor(random() * 9999) +
  pick(['', '/', '?page=2'])

// one paragraph per source line, as many people write with soft wrapping
const paragraph = () =>
  Array.from({ length: 5 + Math.floor(random() * 3) }, sentence).join(' ')
// a reference-list style line: prose with several bare and \url links
const urlLine = () => {
  const parts = []
  for (let i = 0; i < 4 + Math.floor(random() * 4); i++) {
    parts.push(pick(VOCABULARY), pick(VOCABULARY))
    parts.push(random() < 0.5 ? url() : `\\url{${url()}}`)
  }
  return parts.join(' ') + '.'
}

function generateSource(pages) {
  const lines = [
    '\\documentclass[11pt]{article}',
    '\\usepackage{amsmath,url}',
    '\\begin{document}',
  ]
  // each block is four paragraphs and a line of links, about 500 words
  for (let page = 1; page <= pages; page++) {
    if (page % 8 === 1) {
      lines.push(`\\section{Section ${page}}\\label{sec:part${page}}`, '')
    }
    for (let i = 0; i < 4; i++) lines.push(paragraph(), '')
    lines.push(urlLine(), '')
    if (page % 10 === 5) {
      lines.push(
        '\\begin{equation}',
        `E_{${page}} = \\sum_{i=1}^{n} m_i c^2 \\label{eq:e${page}}`,
        '\\end{equation}',
        '\\begin{verbatim}',
        `for sample in samples: process(sample, page=${page})`,
        '\\end{verbatim}',
        ''
      )
    }
  }
  // an appendix of links, one per line
  lines.push('\\section{Links}\\label{sec:links}', '')
  const urlHeavyFrom = lines.length + 1
  for (let i = 0; i < 300; i++) lines.push(urlLine(), '')
  const urlHeavyTo = lines.length
  // and one pasted reference list on a single line
  const longLine = Array.from(
    { length: 300 },
    () => `${pick(VOCABULARY)} ${url()}`
  ).join(' ')
  lines.push(longLine, '', '\\end{document}', '')
  return {
    source: lines.join('\n'),
    urlHeavyFrom,
    urlHeavyTo,
    longLineNumber: lines.length - 3,
  }
}

// The extraction before the bare-URL filter (as on staging before #76), for
// the cost of that filter. The \texttt exclusion is in the parser, so it
// applies to both.
function* wordsWithoutUrlFilter(view, line, lang, segmenter) {
  for (const span of getNormalTextSpansFromLine(view, line)) {
    if (segmenter) {
      for (const value of segmenter.segment(span.text)) {
        if (value.isWordLike) yield value.segment
      }
    } else {
      for (const match of span.text.matchAll(WORD_REGEX)) yield match[0]
    }
  }
}

const median = values => {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.floor(sorted.length / 2)]
}

function time(fn) {
  const samples = []
  let result
  for (let i = 0; i < RUNS; i++) {
    const t0 = performance.now()
    result = fn()
    samples.push(performance.now() - t0)
  }
  return { median: median(samples), max: Math.max(...samples), result }
}

const ms = value => `${value.toFixed(value < 10 ? 2 : 0)} ms`

function extract(view, from, to, extractor, segmenter) {
  const words = []
  for (let n = from; n <= to; n++) {
    for (const word of extractor(
      view,
      view.state.doc.line(n),
      'en_US',
      segmenter
    )) {
      words.push(typeof word === 'string' ? word : word.text)
    }
  }
  return words
}

async function loadHunspell() {
  let dictionaries
  try {
    dictionaries = path.join(
      path.dirname(require.resolve('@overleaf/dictionaries/package.json')),
      'dictionaries'
    )
  } catch {
    return null
  }
  const dic = path.join(dictionaries, 'en_US.dic')
  const aff = path.join(dictionaries, 'en_US.aff')
  if (!fs.existsSync(dic) || !fs.existsSync(aff)) return null

  const wasmDir = path.join(
    __dirname,
    '../../frontend/js/features/source-editor/hunspell/wasm'
  )
  // the build targets a web worker
  globalThis.self = globalThis.self || globalThis
  const { default: Hunspell } = await import(
    pathToFileURL(path.join(wasmDir, 'hunspell.mjs')).href
  )
  const t0 = performance.now()
  const hunspell = await Hunspell({
    wasmBinary: fs.readFileSync(path.join(wasmDir, 'hunspell.wasm')),
  })
  const { cwrap, FS, MEMFS, stringToNewUTF8, _free } = hunspell
  const create = cwrap('Hunspell_create', 'number', ['number', 'number'])
  const spell = cwrap('Hunspell_spell', 'number', ['number', 'number'])
  FS.mkdir('/dictionaries')
  FS.mount(MEMFS, {}, '/dictionaries')
  FS.writeFile('/dictionaries/index.dic', fs.readFileSync(dic))
  FS.writeFile('/dictionaries/index.aff', fs.readFileSync(aff))
  const pointer = create(
    stringToNewUTF8('/dictionaries/index.aff'),
    stringToNewUTF8('/dictionaries/index.dic')
  )
  const loadTime = performance.now() - t0
  // as the worker's spell(): the indexes of the misspelled words
  const check = words => {
    const misspelled = []
    words.forEach((word, index) => {
      const wordPointer = stringToNewUTF8(word)
      if (spell(pointer, wordPointer) === 0) misspelled.push(index)
      _free(wordPointer)
    })
    return misspelled
  }
  return { check, loadTime }
}

async function main() {
  const { source, urlHeavyFrom, urlHeavyTo, longLineNumber } =
    generateSource(PAGES)
  if (argv.tex) fs.writeFileSync(argv.tex, source)

  const initialState = EditorState.create({
    doc: source,
    extensions: [new LanguageSupport(LaTeXLanguage)],
  })
  const parseStart = performance.now()
  ensureSyntaxTree(initialState, initialState.doc.length, 120_000)
  const parseTime = performance.now() - parseStart
  // The editor parses in the background and its state then holds the whole
  // tree; an empty transaction does the same here
  const state = initialState.update({}).state
  if (syntaxTree(state).length !== state.doc.length) {
    throw new Error('the source was not fully parsed')
  }
  // getWordsFromLine reads only view.state
  const view = { state }
  const lines = state.doc.lines
  const segmenter = new Intl.Segmenter('en-US', { granularity: 'word' })
  const proseWords = source.split(/\s+/).length

  console.log(`Node ${process.version}, ${RUNS} runs each, median (max)`)
  console.log(
    `Source: ${PAGES} blocks of generated text and the links, ${lines} lines, ` +
      `${(source.length / 1024).toFixed(0)} KiB, ${proseWords} whitespace-separated tokens`
  )
  console.log(`Full parse of the source (once): ${ms(parseTime)}`)

  const report = (label, run, unit = 'words') => {
    const { median, max, result } = time(run)
    console.log(
      `${label.padEnd(58)} ${ms(median).padStart(9)} (${ms(max)})  ${result.length} ${unit}`
    )
    return result
  }

  console.log('\nWhole document')
  const allRegex = report('  regex words, URL filter', () =>
    extract(view, 1, lines, getWordsFromLine)
  )
  report('  regex words, no URL filter (before #76)', () =>
    extract(view, 1, lines, wordsWithoutUrlFilter)
  )
  report('  Intl.Segmenter words, URL filter', () =>
    extract(view, 1, lines, getWordsFromLine, segmenter)
  )
  report('  Intl.Segmenter words, no URL filter (before #76)', () =>
    extract(view, 1, lines, wordsWithoutUrlFilter, segmenter)
  )

  console.log(`\nOne check of a ${VIEWPORT_LINES}-line viewport`)
  const windows = {
    'start of the document': 1,
    middle: Math.floor(lines / 2),
    'URL-heavy appendix': urlHeavyFrom,
  }
  for (const [name, from] of Object.entries(windows)) {
    const to = Math.min(from + VIEWPORT_LINES - 1, lines)
    report(`  ${name}, Intl.Segmenter`, () =>
      extract(view, from, to, getWordsFromLine, segmenter)
    )
    report(`  ${name}, regex`, () => extract(view, from, to, getWordsFromLine))
  }

  const longLine = state.doc.line(longLineNumber)
  console.log(`\nOne pasted line of 300 links (${longLine.length} characters)`)
  report('  Intl.Segmenter, URL filter', () =>
    extract(view, longLineNumber, longLineNumber, getWordsFromLine, segmenter)
  )
  report('  Intl.Segmenter, no URL filter (before #76)', () =>
    extract(
      view,
      longLineNumber,
      longLineNumber,
      wordsWithoutUrlFilter,
      segmenter
    )
  )
  console.log(`  URL-heavy appendix lines: ${urlHeavyFrom}-${urlHeavyTo}`)

  const hunspell = await loadHunspell()
  if (!hunspell) {
    console.log(
      '\nHunspell: skipped, no en_US dictionary in @overleaf/dictionaries'
    )
    return
  }
  console.log(`\nHunspell en_US (the committed WebAssembly build, in Node)`)
  console.log(
    `  load the module and dictionary (once a session): ${ms(hunspell.loadTime)}`
  )
  const unique = [...new Set(allRegex)]
  const flagged = report(
    `  check the ${unique.length} distinct words of the document`,
    () => hunspell.check(unique),
    'flagged'
  )
  console.log(`    flagged: ${flagged.map(index => unique[index]).join(', ')}`)
  const viewportTo = urlHeavyFrom + VIEWPORT_LINES - 1
  for (const [label, extractor] of [
    ['URL filter', getWordsFromLine],
    ['no URL filter (before #76)', wordsWithoutUrlFilter],
  ]) {
    const words = [
      ...new Set(extract(view, urlHeavyFrom, viewportTo, extractor, segmenter)),
    ]
    const misspelled = report(
      `  check one URL-heavy viewport, ${label}`,
      () => hunspell.check(words),
      'flagged'
    )
    const shown = misspelled.slice(0, 8).map(index => words[index])
    if (misspelled.length > shown.length) shown.push('...')
    console.log(
      `    ${words.length} distinct words; flagged: ${shown.join(', ') || 'none'}`
    )
  }
}

main().catch(error => {
  console.error(error)
  process.exit(1)
})
