// The handout: where the slides stand on the paper, and the file that puts
// them there. The picture in the dialog is drawn from the same numbers.

export const LAYOUTS = ['2', '3', '4', '6'] as const
export type Layout = (typeof LAYOUTS)[number]

export type HandoutOptions = {
  layout: Layout
  grey: boolean
  numbers: boolean
  frames: boolean
}

/** In millimetres, from the top left corner of the paper */
export type Box = { x: number; y: number; width: number; height: number }

export type Paper = {
  width: number
  height: number
  /** the room that each slide gets, and the slide in it */
  slides: Box[]
  /** lines for notes, for each slide */
  notes: { from: number; to: number; ys: number[] }[]
  /** the middle of the page number */
  number: { x: number; y: number }
}

const MARGIN = 12
const FOOT = 17
const LINE_STEP = 8

const round = (value: number) => Math.round(value * 10) / 10

/** The grid of a page; `ratio` is the width of a slide for a height of 1 */
export function paperFor(layout: Layout, ratio: number): Paper {
  const [width, height] = layout === '4' ? [297, 210] : [210, 297]
  const columns = layout === '4' || layout === '6' ? 2 : 1
  const rows = Number(layout) / columns
  const gap = layout === '2' ? 12 : 9
  const withNotes = layout === '3'
  const cell = {
    width: withNotes
      ? 90
      : (width - 2 * MARGIN - (columns - 1) * gap) / columns,
    height: (height - MARGIN - FOOT - (rows - 1) * gap) / rows,
  }
  const slide = {
    width: Math.min(cell.width, cell.height * ratio),
    height: Math.min(cell.height, cell.width / ratio),
  }
  const slides: Box[] = []
  const notes: Paper['notes'] = []
  for (let n = 0; n < Number(layout); n++) {
    const left = MARGIN + (n % columns) * (cell.width + gap)
    const top = MARGIN + Math.floor(n / columns) * (cell.height + gap)
    slides.push({
      x: round(left + (cell.width - slide.width) / 2),
      // beside the lines the slide starts where they do
      y: round(withNotes ? top : top + (cell.height - slide.height) / 2),
      width: round(slide.width),
      height: round(slide.height),
    })
    if (withNotes) {
      const count = Math.floor(cell.height / LINE_STEP)
      notes.push({
        from: MARGIN + cell.width + gap,
        to: width - MARGIN,
        ys: Array.from({ length: count }, (_, i) =>
          round(top + (i + 1) * LINE_STEP)
        ),
      })
    }
  }
  return {
    width,
    height,
    slides,
    notes,
    number: { x: width / 2, y: height - 9 },
  }
}

export const pagesFor = (slides: number, layout: Layout) =>
  Math.max(1, Math.ceil(slides / Number(layout)))

/** TeX reads these in the name of a file as something else */
export const isPlainName = (name: string) => !/[%#~\\{}^$&"]/.test(name)

const mm = (value: number) => `${round(value)}mm`

/** The file that makes the handout of the slides in `slidesName` beside it */
export function handoutFile(
  slidesName: string,
  ratio: number,
  { layout, grey, numbers, frames }: HandoutOptions,
  program: string | null = null
) {
  const paper = paperFor(layout, ratio)
  const count = Number(layout)
  const sheet = count + 1
  const [{ width, height }] = paper.slides
  const drawsNotes = paper.notes.length > 0
  const drawsSheet = drawsNotes || numbers
  const lines = [
    ...(program ? [`% !TEX program = ${program}`] : []),
    `% Handout of ${slidesName}: ${layout} slides on each A4 page${drawsNotes ? ', with lines for notes' : ''}.`,
    '% Keep this file open and press Recompile. It reads the slides as they are now.',
    '',
    '% The slides with the option "handout": each one once, without its steps.',
    '\\let\\slidesclass\\documentclass',
    '\\renewcommand{\\documentclass}[2][]{\\slidesclass[#1,handout]{#2}}',
  ]
  if (grey) {
    lines.push(
      '% Grey for printing. Photos keep their colours.',
      '\\PassOptionsToPackage{gray}{xcolor}'
    )
  }
  lines.push(
    '',
    '\\AddToHook{begindocument/before}{%',
    '  \\setbeameroption{hide notes} % what the speaker reads is not printed',
    '  \\usepackage{pgfpages}',
    `  \\pgfpagesphysicalpageoptions{logical pages=${drawsSheet ? sheet : count},`,
    `    last logical shipout=${count},`,
    `    physical width=${mm(paper.width)}, physical height=${mm(paper.height)}}`,
    '  % Only for a place that has a slide: the last page may have less.',
    '  \\newcommand{\\ifslide}[2]{\\expandafter\\ifvoid',
    '    \\csname pgfpages@box@#1\\endcsname\\else #2\\fi}'
  )
  if (frames) {
    lines.push(
      '  \\newcommand{\\slideframe}{\\color{black!60}%',
      '    \\pgfsetlinewidth{2pt}\\pgfusepath{stroke}}'
    )
  }
  lines.push(
    '  % \\putslide{number}{middle from the left}{middle from below}',
    '  % The first line forgets the screen for notes, which repeats a slide.',
    '  \\newcommand{\\putslide}[3]{%',
    '    \\expandafter\\let\\csname pgfpages@p@#1@copy\\endcsname\\relax',
    '    \\pgfpageslogicalpageoptions{#1}{%',
    '    scale=2, border shrink=0pt, center=\\pgfpoint{#2}{#3},',
    `    resized width=${mm(width)}, resized height=${mm(height)},`,
    `    border code=${frames ? '\\ifslide{#1}{\\slideframe}' : ''}\\pgfusepath{discard}}}`,
    ...paper.slides.map(
      (box, i) =>
        `  \\putslide{${i + 1}}{${mm(box.x + box.width / 2)}}{${mm(
          paper.height - box.y - box.height / 2
        )}}`
    )
  )
  if (drawsNotes) {
    const { from, to } = paper.notes[0]
    lines.push(
      '  % \\notelines{number of the slide}{first line from below}',
      '  \\usepackage{pgffor}',
      '  \\newcommand{\\notelines}[2]{\\ifslide{#1}{\\color{black!40}%',
      `    \\foreach \\i in {0,...,${paper.notes[0].ys.length - 1}}{%`,
      `      \\pgfpathmoveto{\\pgfpoint{${mm(from)}}{#2-\\i*${LINE_STEP}mm}}%`,
      `      \\pgfpathlineto{\\pgfpoint{${mm(to)}}{#2-\\i*${LINE_STEP}mm}}%`,
      '      \\pgfsetlinewidth{0.4pt}\\pgfusepath{stroke}}}}'
    )
  }
  if (drawsSheet) {
    if (numbers) lines.push('  \\newcounter{handoutpage}')
    lines.push('  \\newcommand{\\drawsheet}{\\pgfusepath{discard}%')
    paper.notes.forEach(({ ys }, i) =>
      lines.push(`    \\notelines{${i + 1}}{${mm(paper.height - ys[0])}}%`)
    )
    if (numbers) {
      const { x, y } = paper.number
      lines.push(
        '    \\stepcounter{handoutpage}%',
        `    \\pgftext[at=\\pgfpoint{${mm(x)}}{${mm(paper.height - y)}}]{\\color{black}%`,
        '      \\normalfont\\fontsize{10}{12}\\selectfont\\arabic{handoutpage}}%'
      )
    }
    lines.push(
      '  }',
      '  % The sheet of paper itself, drawn last',
      `  \\pgfpageslogicalpageoptions{${sheet}}{scale=1, border shrink=0pt,`,
      `    original width=${mm(paper.width)}, original height=${mm(paper.height)},`,
      `    center=\\pgfpoint{${mm(paper.width / 2)}}{${mm(paper.height / 2)}},`,
      '    border code=\\drawsheet}'
    )
  }
  lines.push('}', '', `\\input{${slidesName}}`, '')
  return lines.join('\n')
}
