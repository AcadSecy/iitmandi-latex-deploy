// The layouts of the shelf, and the LaTeX of a slide with one of them
import type { PreambleNeeds } from '../../../editor-toolbox/frontend/js/preamble-needs'
import {
  hasVerbatim,
  latexLines,
  TextProblem,
  typedLine,
  typedToLatex,
} from '../../../question-paper/frontend/js/typed-text'
import { equationTex } from './equation'

export const LAYOUTS = [
  'points',
  'columns',
  'picture-left',
  'picture-right',
  'picture',
  'statement',
  'table',
  'quote',
  'equation',
  'code',
  'steps',
  'section',
  'thanks',
] as const
export type LayoutId = (typeof LAYOUTS)[number]

/** One set of fields for all layouts, so that a text survives a change of mind */
export type Fields = {
  title: string
  /** The words of the last slide, and the name of a new section */
  closing: string
  section: string
  /** One point in each line; a line that starts with a space or a - goes below */
  points: string
  leftHeading: string
  left: string
  rightHeading: string
  right: string
  /** As \includegraphics needs it */
  picture: string
  caption: string
  statement: string
  note: string
  /** The first row and the first column are the headings */
  rows: string[][]
  quote: string
  who: string
  equation: string
  /** "F = the force", one in each line */
  terms: string
  language: string
  code: string
  name: string
  email: string
  link: string
}

export type FieldName = keyof Fields

export const emptyFields = (): Fields => ({
  title: '',
  closing: '',
  section: '',
  points: '',
  leftHeading: '',
  left: '',
  rightHeading: '',
  right: '',
  picture: '',
  caption: '',
  statement: '',
  note: '',
  rows: [
    ['', '', ''],
    ['', '', ''],
    ['', '', ''],
  ],
  quote: '',
  who: '',
  equation: '',
  terms: '',
  language: 'Python',
  code: '',
  name: '',
  email: '',
  link: '',
})

/** What stands on a slide until something is written */
export const EXAMPLES: Fields = {
  title: 'The title of this slide',
  closing: 'Thank you',
  section: 'The next part',
  points: 'The first point\nThe second point\nThe third point',
  leftHeading: 'Before',
  left: 'One thing\nAnother thing',
  rightHeading: 'After',
  right: 'One thing\nAnother thing',
  picture: '',
  caption: '',
  statement: 'One sentence to remember',
  note: '',
  rows: [
    ['', 'Method A', 'Method B'],
    ['Accuracy', '91%', '95%'],
    ['Time', '2 s', '5 s'],
  ],
  quote: 'Write down the words of somebody here.',
  who: 'Their name',
  equation: 'F = m a',
  terms: 'F = the force\nm = the mass\na = the acceleration',
  language: 'Python',
  code: 'for i in range(3):\n    print(i)',
  name: 'Your name',
  email: '',
  link: '',
}

/** What the layout has fields for */
export const FIELDS_OF: Record<LayoutId, FieldName[]> = {
  points: ['title', 'points'],
  columns: ['title', 'leftHeading', 'left', 'rightHeading', 'right'],
  'picture-left': ['title', 'picture', 'caption', 'points'],
  'picture-right': ['title', 'picture', 'caption', 'points'],
  picture: ['title', 'picture', 'caption'],
  statement: ['statement', 'note'],
  table: ['title', 'rows'],
  quote: ['title', 'quote', 'who'],
  equation: ['title', 'equation', 'terms'],
  code: ['title', 'language', 'code'],
  steps: ['title', 'points'],
  section: ['section', 'note'],
  thanks: ['closing', 'name', 'email', 'link'],
}

/** Fields that may stay empty: nothing stands in for them */
const OPTIONAL: Partial<Record<LayoutId, FieldName[]>> = {
  columns: ['leftHeading', 'rightHeading'],
  'picture-left': ['caption'],
  'picture-right': ['caption'],
  picture: ['title', 'caption'],
  statement: ['note'],
  quote: ['title'],
  equation: ['terms'],
  section: ['note'],
  thanks: ['name', 'email', 'link'],
}

export const LANGUAGES = [
  'Python',
  'C',
  'C++',
  'Java',
  'Matlab',
  'R',
  'bash',
  'SQL',
  'Verilog',
  'HTML',
  '',
]

const isBlank = (value: string | string[][]) =>
  typeof value === 'string'
    ? value.trim() === ''
    : value.every(row => row.every(cell => cell.trim() === ''))

/** The fields of a layout as the slide shows them, with examples for the gaps */
export function shownFields(layout: LayoutId, fields: Fields): Fields {
  const shown: Record<string, unknown> = { ...fields }
  // the title may come from another layout
  const isUntouched = FIELDS_OF[layout]
    .filter(name => !['title', 'language', 'picture'].includes(name))
    .every(name => isBlank(fields[name]))
  for (const name of FIELDS_OF[layout]) {
    const isOptional = OPTIONAL[layout]?.includes(name)
    if (!isBlank(fields[name])) continue
    if (name === 'title' ? !isOptional : !isOptional || isUntouched) {
      shown[name] = EXAMPLES[name]
    }
  }
  if (layout === 'code') shown.language = fields.language
  return shown as Fields
}

export type Point = { text: string; level: 0 | 1 }

/** The lines of a field as points, and points below points */
export function pointsOf(text: string): Point[] {
  const points: Point[] = []
  for (const line of text.split('\n')) {
    const words = line.trim().replace(/^[-*•]\s+/, '')
    if (!words) continue
    const isBelow = /^(?:\s+|[-*•]\s)/.test(line) && points.length > 0
    points.push({ text: words, level: isBelow ? 1 : 0 })
  }
  return points
}

/** "F = the force" as a sign and its meaning */
export function termsOf(text: string) {
  return text
    .split('\n')
    .filter(line => line.trim())
    .map(line => {
      const found = /^\s*(\$[^$]+\$|[^=:]+?)\s*[=:]\s*(.+)$/.exec(line)
      return found
        ? { sign: found[1].replace(/^\$|\$$/g, ''), meaning: found[2].trim() }
        : { sign: '', meaning: line.trim() }
    })
}

export type Problem = {
  field: FieldName
  problem: TextProblem | 'end' | 'letters' | 'address'
}

export type SlideCode = {
  code: string
  needs: PreambleNeeds
  problems: Problem[]
}

export type DeckLook = {
  /** The theme makes a slide for each section by itself */
  hasSectionSlides: boolean
}

const PICTURE_FALLBACK = 'example-image'

class Writer {
  lines: string[] = []
  problems: Problem[] = []

  constructor(private fields: Fields) {}

  private check(field: FieldName, tex: string, problem: TextProblem | null) {
    const found = problem ?? (hasVerbatim(tex) ? 'verbatim' : null)
    if (found) this.problems.push({ field, problem: found })
    return tex
  }

  line(field: FieldName, typed = this.fields[field] as string) {
    const { tex, problem } = typedLine(typed, false)
    return this.check(field, tex, problem)
  }

  text(field: FieldName) {
    const { tex, problem } = typedToLatex(this.fields[field] as string, false)
    return this.check(field, tex, problem)
  }

  add(tex: string, indent = '') {
    this.lines.push(...latexLines(tex, indent))
  }

  points(field: FieldName, indent: string, env = 'itemize', option = '') {
    const item = (text: string, at: string) => {
      const tex = this.line(field, text)
      this.add(`\\item${tex.startsWith('[') ? '{}' : ''} ${tex}`, at)
    }
    this.lines.push(`${indent}\\begin{${env}}${option}`)
    let isBelow = false
    for (const { text, level } of pointsOf(this.fields[field] as string)) {
      if (level === 1 && !isBelow) {
        this.lines.push(`${indent}    \\begin{itemize}`)
      } else if (level === 0 && isBelow) {
        this.lines.push(`${indent}    \\end{itemize}`)
      }
      isBelow = level === 1
      item(text, indent + (isBelow ? '      ' : '  '))
    }
    if (isBelow) this.lines.push(`${indent}    \\end{itemize}`)
    this.lines.push(`${indent}\\end{${env}}`)
  }

  picture(indent: string, height: string) {
    const { picture } = this.fields
    const isMissing = picture === ''
    this.lines.push(
      ...(isMissing ? [`${indent}% put the name of your picture here`] : []),
      `${indent}\\includegraphics[width=\\linewidth, height=${height}\\textheight,`,
      `${indent}  keepaspectratio]{${isMissing ? PICTURE_FALLBACK : picture}}`
    )
    const caption = this.line('caption')
    if (caption) this.add(`\\par\\smallskip{\\small ${caption}\\par}`, indent)
  }
}

const COLOURED = '\\usebeamercolor[fg]{structure}'

function tableRows(rows: string[][]) {
  const width = Math.max(...rows.map(row => row.length))
  const used = Array.from({ length: width }, (_, c) =>
    rows.some(row => row[c]?.trim())
  )
  const last = used.lastIndexOf(true)
  return rows
    .filter(row => row.some(cell => cell.trim()))
    .map(row => Array.from({ length: last + 1 }, (_, c) => row[c] ?? ''))
}

/** The cells that print, without empty rows and columns at the end */
export const shownRows = tableRows

/** An address as \href can have it, or null */
function address(text: string, isMail: boolean) {
  const typed = text.trim()
  if (isMail) {
    return /^[^\s@{}\\,;<>"]+@[^\s@{}\\,;<>"]+$/.test(typed)
      ? `mailto:${typed}`
      : null
  }
  const url = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`
  return /^https?:\/\/[^\s{}\\<>"^`|]+$/i.test(url) ? url : null
}

/** The slide with a layout, ready to stand between two others */
export function slideCode(
  layout: LayoutId,
  fields: Fields,
  look: DeckLook = { hasSectionSlides: false }
): SlideCode {
  const shown = shownFields(layout, fields)
  const writer = new Writer(shown)
  const { lines } = writer
  const needs: PreambleNeeds = {}
  const begin = (options = '') => {
    const title = shown.title.trim() ? writer.line('title') : ''
    lines.push(
      `\\begin{frame}${options || (title ? '' : '[plain]')}${title ? `{${title}}` : ''}`
    )
  }
  const usesGraphics = () => {
    needs.packages = [{ name: 'graphicx' }]
  }

  switch (layout) {
    case 'points':
      begin()
      writer.points('points', '  ')
      break
    case 'steps':
      begin()
      lines.push('  % one more point shows with every click')
      writer.points('points', '  ', 'enumerate', '[<+->]')
      break
    case 'columns':
      begin()
      lines.push('  \\begin{columns}[T]')
      for (const side of ['left', 'right'] as const) {
        const heading = writer.line(`${side}Heading`)
        lines.push('    \\begin{column}{0.48\\textwidth}')
        if (heading) lines.push(`      \\begin{block}{${heading}}`)
        writer.points(side, heading ? '        ' : '      ')
        if (heading) lines.push('      \\end{block}')
        lines.push('    \\end{column}')
      }
      lines.push('  \\end{columns}')
      break
    case 'picture-left':
    case 'picture-right': {
      usesGraphics()
      begin()
      lines.push('  \\begin{columns}[c]')
      const picture = () => {
        lines.push('    \\begin{column}{0.48\\textwidth}', '      \\centering')
        writer.picture('      ', '0.7')
        lines.push('    \\end{column}')
      }
      if (layout === 'picture-left') picture()
      lines.push('    \\begin{column}{0.48\\textwidth}')
      writer.points('points', '      ')
      lines.push('    \\end{column}')
      if (layout === 'picture-right') picture()
      lines.push('  \\end{columns}')
      break
    }
    case 'picture':
      usesGraphics()
      begin()
      lines.push('  \\centering')
      writer.picture(
        '  ',
        shown.title.trim() ? '0.75' : shown.caption.trim() ? '0.85' : '0.95'
      )
      break
    case 'statement':
      lines.push('\\begin{frame}[plain]', '  \\centering')
      writer.add(
        `{\\LARGE\\bfseries${COLOURED} ${writer.line('statement')}\\par}`,
        '  '
      )
      if (shown.note.trim()) {
        lines.push('  \\bigskip')
        writer.add(writer.line('note'), '  ')
      }
      break
    case 'table': {
      needs.packages = [{ name: 'booktabs' }]
      begin()
      const rows = tableRows(shown.rows)
      const isWide =
        rows[0].reduce(
          (sum, _, c) =>
            sum + Math.max(...rows.map(row => row[c].trim().length)) + 3,
          0
        ) > 58 || rows.length > 9
      lines.push('  \\centering')
      if (isWide) lines.push('  \\small')
      lines.push(
        `  \\begin{tabular}{l${'c'.repeat(rows[0].length - 1)}}`,
        '    \\toprule'
      )
      rows.forEach((row, r) => {
        const cells = row.map(cell => {
          const tex = cell.trim() ? writer.line('rows', cell) : ''
          return r === 0 && tex ? `\\textbf{${tex}}` : tex
        })
        // a [ or * after \\ would be read as a part of it
        const first = r > 0 && /^[[*]/.test(cells[0]) ? '{}' : ''
        writer.add(`${first}${cells.join(' & ').trimStart()} \\\\`, '    ')
        if (r === 0) lines.push('    \\midrule')
      })
      lines.push('    \\bottomrule', '  \\end{tabular}')
      break
    }
    case 'quote':
      begin()
      lines.push('  \\centering')
      writer.add(
        `{\\Large\\itshape \`\`${writer.line('quote').replace(/^``([^]*)''$/, '$1')}''\\par}`,
        '  '
      )
      lines.push('  \\medskip')
      writer.add(`--- ${writer.line('who')}`, '  ')
      break
    case 'equation': {
      begin()
      const { tex, problem } = typedToLatex(
        `$$${equationTex(shown.equation)}$$`,
        false
      )
      if (problem) writer.problems.push({ field: 'equation', problem })
      lines.push('  \\[')
      writer.add(tex.slice(2, -2).trim(), '    ')
      lines.push('  \\]')
      const terms = termsOf(shown.terms)
      if (terms.length > 0) {
        lines.push('  \\begin{itemize}')
        for (const { sign, meaning } of terms) {
          const code = sign ? typedToLatex(`$${sign}$`, false) : null
          if (code?.problem) {
            writer.problems.push({ field: 'terms', problem: code.problem })
          }
          const text = writer.line('terms', meaning)
          writer.add(
            `\\item${code ? `[${code.tex}]` : text.startsWith('[') ? '{}' : ''} ${text}`,
            '    '
          )
        }
        lines.push('  \\end{itemize}')
      }
      break
    }
    case 'code': {
      begin('[fragile]')
      const code = shown.code.replace(/\r\n?/g, '\n').replace(/^\n+|\s+$/g, '')
      if (/\\end\s*\{(?:frame|lstlisting|verbatim)\}/.test(code)) {
        writer.problems.push({ field: 'code', problem: 'end' })
      }
      // what word processors make of quotes and dashes
      const text = code
        .replace(/\t/g, '    ')
        .replace(/[\u201c\u201d]/g, '"')
        .replace(/[\u2018\u2019]/g, "'")
        .replace(/[\u2013\u2212]/g, '-')
        .replace(/\u00a0/g, ' ')
      if (/[^\u0000-\u00ff]/.test(text)) {
        writer.problems.push({ field: 'code', problem: 'letters' })
      }
      // the listings package reads only plain letters
      if (/[^\u0000-\u007f]/.test(text)) {
        lines.push('\\begin{verbatim}', text, '\\end{verbatim}')
      } else {
        needs.packages = [{ name: 'listings' }]
        const { language } = shown
        lines.push(
          `\\begin{lstlisting}[${language ? `language=${language}, ` : ''}basicstyle=\\ttfamily\\small,`,
          '  columns=fullflexible, keepspaces=true, showstringspaces=false]',
          text,
          '\\end{lstlisting}'
        )
      }
      break
    }
    case 'section': {
      const title = writer.line('section')
      const note = shown.note.trim() ? writer.line('note') : ''
      lines.push(`\\section{${title}}`)
      if (look.hasSectionSlides) {
        return { code: lines.join('\n'), needs, problems: writer.problems }
      }
      lines.push('\\begin{frame}[plain]', '  \\centering')
      writer.add(`{\\Huge\\bfseries${COLOURED} ${title}\\par}`, '  ')
      if (note) {
        lines.push('  \\bigskip')
        writer.add(note, '  ')
      }
      break
    }
    case 'thanks': {
      lines.push('\\begin{frame}[plain]', '  \\centering')
      writer.add(
        `{\\Huge\\bfseries${COLOURED} ${writer.line('closing')}\\par}`,
        '  '
      )
      const contact: string[] = []
      if (shown.name.trim()) contact.push(writer.line('name'))
      for (const field of ['email', 'link'] as const) {
        if (!shown[field].trim()) continue
        const url = address(shown[field], field === 'email')
        if (!url) writer.problems.push({ field, problem: 'address' })
        const { tex } = typedLine(shown[field], false)
        contact.push(
          url
            ? `\\href{${url.replace(/[%#&]/g, '\\$&')}}{\\texttt{${tex}}}`
            : tex
        )
      }
      if (contact.length > 0) {
        lines.push('  \\bigskip')
        contact.forEach((line, index) =>
          writer.add(
            `${line}${index < contact.length - 1 ? '\\par' : ''}`,
            '  '
          )
        )
      }
      break
    }
  }
  lines.push('\\end{frame}')
  return { code: lines.join('\n'), needs, problems: writer.problems }
}
