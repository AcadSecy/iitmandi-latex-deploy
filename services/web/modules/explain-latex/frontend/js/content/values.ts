import { splitList } from '../../../../page-setup/frontend/js/preamble'

const UNITS: Record<string, string> = {
  cm: 'centimetres',
  mm: 'millimetres',
  in: 'inches (2.54 cm)',
  pt: 'points (about 0.35 mm)',
  bp: 'points of a PDF (about 0.35 mm)',
  em: 'times the size of the letters',
  ex: 'times the height of a small x',
}
const WIDTHS: Record<string, string> = {
  linewidth: 'the width of the line',
  textwidth: 'the width of the text',
  columnwidth: 'the width of the column',
  paperwidth: 'the width of the paper',
  hsize: 'the width of the line',
  textheight: 'the height of the text',
  paperheight: 'the height of the paper',
  baselineskip: 'the distance between two lines',
  parindent: 'the space at the start of a paragraph',
  parskip: 'the space between paragraphs',
  height: 'the height of the picture or box',
  width: 'the width of the picture or box',
}

/** A length in words, or null for one that is calculated */
export function lengthInWords(value: string): string | null {
  const text = value.trim()
  if (text === '!') return 'the size that fits'
  const match =
    /^([-+]?\d*[.,]?\d*)\s*(?:\\([a-zA-Z]+)|(cm|mm|in|pt|bp|em|ex))$/.exec(text)
  if (!match) return null
  const [, number, name, unit] = match
  const size = Number(number.replace(',', '.') || '1')
  if (name) {
    const what = WIDTHS[name]
    if (!what || !Number.isFinite(size)) return null
    if (number === '' || size === 1) return what
    return `${Number((size * 100).toFixed(1))} percent of ${what}`
  }
  if (number === '' || !Number.isFinite(size)) return null
  return `${size} ${UNITS[unit]}`
}

const withLength = (about: string) => (value: string) => {
  const words = lengthInWords(value)
  return words ? `${about}: ${words}` : about
}
const fixed = (about: string) => () => about

type Meaning = (value: string) => string

const GRAPHICS: Record<string, Meaning> = {
  width: withLength('how wide the picture is'),
  height: withLength('how high the picture is'),
  totalheight: withLength('how high the picture is, with what hangs below'),
  scale: value =>
    Number(value) > 0
      ? `${Number((Number(value) * 100).toFixed(1))} percent of its own size`
      : 'its size next to its own size',
  angle: value => `turned by ${value} degrees, against the clock`,
  trim: fixed('how much is cut off at the left, bottom, right and top'),
  clip: fixed('hides what trim cuts off'),
  page: value => `page ${value} of a PDF file`,
  keepaspectratio: fixed('never stretches the picture'),
  draft: fixed('shows only a frame'),
}

const MARGIN: Record<string, Meaning> = {
  margin: withLength('all four margins'),
  left: withLength('the left margin'),
  right: withLength('the right margin'),
  top: withLength('the top margin'),
  bottom: withLength('the bottom margin'),
  lmargin: withLength('the left margin'),
  rmargin: withLength('the right margin'),
  tmargin: withLength('the top margin'),
  bmargin: withLength('the bottom margin'),
  hmargin: withLength('the left and right margins'),
  vmargin: withLength('the top and bottom margins'),
  inner: withLength('the margin at the binding'),
  outer: withLength('the margin at the open side'),
  bindingoffset: withLength('extra space for the binding'),
  textwidth: withLength('the width of the text'),
  textheight: withLength('the height of the text'),
  headheight: withLength('the room for the header'),
  headsep: withLength('the space under the header'),
  footskip: withLength('how far down the foot of the page is'),
  includehead: fixed('counts the header as text'),
  includefoot: fixed('counts the foot of the page as text'),
  includeheadfoot: fixed('counts header and foot as text'),
  landscape: fixed('turns the paper to the side'),
  showframe: fixed('draws the margins, to check them'),
}

const PAPER: Record<string, Meaning> = {
  a4paper: fixed('paper of the size A4, as in India'),
  a5paper: fixed('paper of the size A5'),
  letterpaper: fixed('paper of the American size Letter'),
}

const CLASS_OPTIONS: Record<string, Meaning> = {
  ...PAPER,
  twocolumn: fixed('sets the text in two columns'),
  onecolumn: fixed('sets the text in one column'),
  twoside: fixed('for printing on both sides: left and right pages differ'),
  oneside: fixed('for printing on one side'),
  landscape: fixed('turns the paper to the side'),
  titlepage: fixed('gives the title a page of its own'),
  notitlepage: fixed('keeps the title and the text on one page'),
  draft: fixed(
    'marks lines that stick out, and shows frames instead of pictures'
  ),
  final: fixed('the normal form for printing'),
  openright: fixed('starts chapters on right-hand pages'),
  openany: fixed('starts chapters on the next page'),
  leqno: fixed('puts the numbers of formulas at the left'),
  fleqn: fixed('puts formulas at the left'),
  handout: fixed('prints each slide once, without steps'),
  compress: fixed('makes the navigation smaller'),
  t: fixed('starts the text at the top of a slide'),
  conference: fixed('the form for a conference paper'),
  journal: fixed('the form for a journal paper'),
}

const CLASSES: Record<string, string> = {
  article: 'for reports without chapters, papers and homework',
  report: 'for longer reports with chapters',
  book: 'for books with chapters, printed on both sides',
  letter: 'for letters',
  beamer: 'for slides',
  standalone: 'for a single drawing that is as large as its page',
  exam: 'for question papers',
  memoir: 'for books and theses, with many settings of its own',
  scrartcl: 'like article, with other looks and more settings',
  scrreprt: 'like report, with other looks and more settings',
  scrbook: 'like book, with other looks and more settings',
  IEEEtran: 'for papers of the IEEE',
  llncs: 'for papers of Springer conferences',
  elsarticle: 'for papers of Elsevier journals',
  acmart: 'for papers of the ACM',
  amsart: 'for papers in mathematics',
  'revtex4-2': 'for papers of the American Physical Society',
  moderncv: 'for a curriculum vitae',
  'iitmandi-thesis': 'for a thesis at IIT Mandi',
}

const PACKAGE_OPTIONS: Record<string, Record<string, Meaning>> = {
  geometry: { ...PAPER, ...MARGIN },
  inputenc: {
    utf8: fixed('the usual way, which knows the letters of all languages'),
    latin1: fixed('an old way for the letters of Western Europe'),
  },
  fontenc: {
    T1: fixed('letters with accents are whole letters'),
    OT1: fixed('the oldest set of letters'),
  },
  babel: {},
  ulem: { normalem: fixed('\\emph stays in italics') },
  xcolor: {
    table: fixed('adds colours for tables'),
    dvipsnames: fixed('adds 68 names of colours, such as ForestGreen'),
    svgnames: fixed('adds the names of colours from web pages'),
    x11names: fixed('adds more than 300 names of colours'),
  },
  hyperref: {
    hidelinks: fixed('links have no frame and no colour'),
    colorlinks: fixed('links are coloured instead of framed'),
    linkcolor: value => `links inside the document are ${value}`,
    citecolor: value => `links to sources are ${value}`,
    urlcolor: value => `web addresses are ${value}`,
    bookmarks: fixed('makes the list of contents beside the PDF'),
    pdftitle: fixed('the title that the PDF reader shows'),
    pdfauthor: fixed('the author that the PDF reader shows'),
  },
  natbib: {
    numbers: fixed('sources are numbers, such as [3]'),
    authoryear: fixed('sources are names and years'),
    round: fixed('uses round brackets'),
    square: fixed('uses square brackets'),
    sort: fixed('sorts several sources in one place'),
    'sort&compress': fixed('sorts sources and shortens 1, 2, 3 to 1-3'),
  },
  biblatex: {
    style: value => `how the sources look: ${value}`,
    backend: value => `the program that sorts the sources: ${value}`,
    sorting: value => `how the list is sorted: ${value}`,
    natbib: fixed('also knows the commands of natbib'),
    maxbibnames: value => `at most ${value} names in the list`,
  },
  caption: {
    font: value => `the letters of the caption: ${value}`,
    labelfont: value => `the letters of the number: ${value}`,
  },
  tcolorbox: {
    most: fixed('loads most of the extra tools'),
    many: fixed('loads many of the extra tools'),
    breakable: fixed('lets boxes go on over the page'),
    skins: fixed('adds more looks'),
    theorems: fixed('adds boxes for theorems'),
  },
  placeins: { section: fixed('does it before each section by itself') },
  enumitem: {
    inline: fixed('adds lists inside a paragraph'),
    shortlabels: fixed('allows short forms such as [(a)]'),
  },
  algpseudocode: { noend: fixed('leaves out lines such as end if') },
  algorithm2e: {
    ruled: fixed('draws lines above and below'),
    linesnumbered: fixed('numbers the lines'),
    vlined: fixed('draws lines beside the blocks'),
  },
  mhchem: { version: value => `works like version ${value}` },
  circuitikz: {
    european: fixed('draws the European signs'),
    american: fixed('draws the American signs'),
    siunitx: fixed('units with siunitx'),
  },
}

const MODELS: Record<string, string> = {
  HTML: 'six signs, as on web pages, such as 3B82F6',
  rgb: 'red, green and blue from 0 to 1',
  RGB: 'red, green and blue from 0 to 255',
  gray: 'grey from 0 (black) to 1 (white)',
  cmyk: 'the four inks of a printer from 0 to 1',
  named: 'a name that exists already',
}

const PLACES: Record<string, string> = {
  h: 'here, if there is room',
  t: 'at the top of a page',
  b: 'at the bottom of a page',
  p: 'on a page with only figures and tables',
  H: 'exactly here (needs the package float)',
  '!': 'with looser rules for the room',
}

export type Detail = { code: string; about: string }

function keys(list: string, meanings: Record<string, Meaning>): Detail[] {
  return splitList(list).map(item => {
    const at = item.indexOf('=')
    const key = (at === -1 ? item : item.slice(0, at)).trim()
    const value = at === -1 ? '' : item.slice(at + 1).trim()
    const size = /^(\d+)pt$/.exec(key)
    const about =
      size && meanings === CLASS_OPTIONS
        ? `letters with a size of ${size[1]} points`
        : Object.hasOwn(meanings, key)
          ? meanings[key](value.replace(/^\{(.*)\}$/, '$1'))
          : ''
    return { code: item.replace(/\s*\n\s*/g, ' '), about }
  })
}

/** The columns of a table, one by one */
export function columns(spec: string): Detail[] {
  const result: Detail[] = []
  const group = (at: number) => {
    let depth = 0
    for (let i = at; i < spec.length; i++) {
      if (spec[i] === '\\') i++
      else if (spec[i] === '{') depth++
      else if (spec[i] === '}' && --depth === 0) return i + 1
    }
    return spec.length
  }
  const add = (code: string, about: string) => result.push({ code, about })
  for (let i = 0; i < spec.length; ) {
    const letter = spec[i]
    const end = spec[i + 1] === '{' ? group(i + 1) : i + 1
    const inside = spec.slice(i + 2, end - 1)
    if (/\s/.test(letter)) {
      i++
      continue
    }
    if (letter === '*') {
      const last = spec[end] === '{' ? group(end) : end
      add(
        spec.slice(i, last),
        `${inside} times the columns ${spec.slice(end + 1, last - 1)}`
      )
      i = last
      continue
    }
    if (letter === '|') add('|', 'a line from top to bottom')
    else if (letter === 'l') add('l', 'a column with its text at the left')
    else if (letter === 'c') add('c', 'a column with its text in the middle')
    else if (letter === 'r') add('r', 'a column with its text at the right')
    else if (letter === 'X')
      add(
        'X',
        'a column that shares the room that is left, with lines that break'
      )
    else if (letter === 'S') {
      const last = spec[i + 1] === '[' ? spec.indexOf(']', i) + 1 : i + 1
      add(
        spec.slice(i, last || i + 1),
        'a column of numbers that line up at the point (siunitx)'
      )
      i = last || i + 1
      continue
    } else if (/[pmb]/.test(letter) && end > i + 1) {
      const wide = lengthInWords(inside)
      const where = { p: 'top', m: 'middle', b: 'bottom' }[letter]
      add(
        spec.slice(i, end),
        `a column with lines that break${wide ? `, as wide as ${wide}` : ''}, lined up at the ${where}`
      )
      i = end
      continue
    } else if (/[>]/.test(letter)) {
      add(spec.slice(i, end), 'done before each cell of the next column')
      i = end
      continue
    } else if (letter === '<') {
      add(spec.slice(i, end), 'done after each cell of the column before')
      i = end
      continue
    } else if (/[@!]/.test(letter)) {
      add(
        spec.slice(i, end),
        letter === '@' && inside === ''
          ? 'no space here'
          : 'stands here between the columns'
      )
      i = end
      continue
    } else {
      add(spec.slice(i, end), 'a kind of column of your own')
      i = end
      continue
    }
    i++
  }
  return result
}

/** What the student's own value means, piece by piece */
export function explainValue(kind: string, value: string, pkg = ''): Detail[] {
  const text = value.trim()
  if (!text) return []
  const one = (about: string | null | undefined): Detail[] =>
    about ? [{ code: text, about }] : []
  switch (kind) {
    case 'length':
      return one(lengthInWords(text))
    case 'graphics':
      return keys(text, GRAPHICS)
    case 'geometry':
      return keys(text, PACKAGE_OPTIONS.geometry)
    case 'class':
      return keys(text, CLASS_OPTIONS)
    case 'classname':
      return one(CLASSES[text])
    case 'package':
      return pkg === 'babel' || pkg === 'polyglossia'
        ? splitList(text).map(code => ({
            code,
            about: code.includes('=') ? '' : 'a language',
          }))
        : keys(text, PACKAGE_OPTIONS[pkg] ?? {})
    case 'keys':
      return keys(text, pkg ? (PACKAGE_OPTIONS[pkg] ?? {}) : {})
    case 'model':
      return one(MODELS[text])
    case 'place':
      return [...text].map(code => ({ code, about: PLACES[code] ?? '' }))
    case 'columns':
      return columns(text)
    default:
      return []
  }
}
