// The files that the tool writes: a design as a command, then one line for
// each person. The picture in the dialog uses the same sizes, in millimetres.
import { List } from './rows'
import { fieldsIn, filled, fontLines, toTex, withFields } from './tex-text'

export const DESIGNS = ['certificate', 'rank', 'tags', 'letter'] as const
export type Design = (typeof DESIGNS)[number]

export const COLOURS = {
  blue: '1F3A6E',
  green: '1E5B43',
  red: '7A1F2B',
  brown: '7A5212',
  black: '222222',
} as const
export type Colour = keyof typeof COLOURS

export type Words = {
  // certificates
  organiser: string
  title: string
  lead: string
  text: string
  date: string
  /** one in each line: "Asha Verma, Convener" */
  signers: string
  // name tags
  event: string
  // letters
  from: string
  to: string
  subject: string
  letter: string
  closing: string
}

export type Plan = {
  design: Design
  list: List
  /** the column with the names */
  name: number
  /** the column with the rank, for the certificate with a rank */
  rank: number | null
  /** the columns below the name on a name tag */
  below: number[]
  words: Words
  colour: Colour
  /** the path of a picture of the project, or null */
  logo: string | null
  /** whether the project compiles with LuaLaTeX */
  isLua?: boolean
}

export const FILE_NAMES: Record<Design, string> = {
  certificate: 'certificates.tex',
  rank: 'certificates.tex',
  tags: 'name-tags.tex',
  letter: 'letters.tex',
}

export const TAGS_ON_A_PAGE = 8
export const MAX_SIGNERS = 4
/** TeX has #1 to #9 */
const MAX_ARGUMENTS = 9

/** The words of a plan that its design prints */
export function usedWords({ design, words }: Pick<Plan, 'design' | 'words'>) {
  if (design === 'tags') return [words.event]
  if (design === 'letter') {
    const { from, date, to, subject, letter, closing } = words
    return [from, date, to, subject, letter, closing]
  }
  const { organiser, title, lead, text, date, signers } = words
  return [organiser, title, lead, text, date, signers]
}

const linesOf = (text: string) =>
  text
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

const paragraphsOf = (text: string) =>
  text
    .split(/\n\s*\n/)
    .map(linesOf)
    .filter(lines => lines.length > 0)

export function signersOf(text: string) {
  return linesOf(text)
    .slice(0, MAX_SIGNERS)
    .map(line => {
      const comma = line.indexOf(',')
      return comma < 0
        ? { name: line, role: '' }
        : {
            name: line.slice(0, comma).trim(),
            role: line.slice(comma + 1).trim(),
          }
    })
}

export { linesOf, paragraphsOf }

export type Problem =
  | { kind: 'no-rows' }
  | { kind: 'no-names' }
  | { kind: 'too-many-fields'; most: number }

const hasName = (plan: Plan) => (row: string[]) =>
  Boolean(row[plan.name]?.trim())

/** The people who get a page: a row without a name is left out */
export const peopleOf = (plan: Plan) => plan.list.rows.filter(hasName(plan))

/** The columns that the design prints, the name first */
function columnsOf(plan: Plan) {
  const { design, list, name, rank, below } = plan
  const columns = [name]
  const add = (column: number) => {
    if (!columns.includes(column)) columns.push(column)
  }
  if (design === 'rank' && rank != null) add(rank)
  if (design === 'tags') below.forEach(add)
  fieldsIn(usedWords(plan).join('\n'), list.heads).columns.forEach(add)
  return columns
}

export function findProblem(plan: Plan): Problem | null {
  if (plan.list.rows.length === 0) return { kind: 'no-rows' }
  if (peopleOf(plan).length === 0) return { kind: 'no-names' }
  return columnsOf(plan).length > MAX_ARGUMENTS
    ? { kind: 'too-many-fields', most: MAX_ARGUMENTS }
    : null
}

/** Breaks a long line of code between words, where TeX reads one space */
function wrap(text: string, indent: string, width = 92) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line && indent.length + line.length + word.length + 1 > width) {
      lines.push(indent + line)
      line = word
    } else {
      line = line ? `${line} ${word}` : word
    }
  }
  lines.push(indent + line)
  return lines
}

const ISSUED = [
  '% Whoever organises the event gives these out and answers for what they say.',
  '% To use the name or the logo of the Institute you need its permission.',
]

const FIT = [
  '% \\fit{width}{words}: words that are too long for the width get smaller',
  '\\newsavebox{\\fitbox}',
  '\\newcommand{\\fit}[2]{\\sbox{\\fitbox}{#2}%',
  '  \\ifdim\\wd\\fitbox>#1\\resizebox{#1}{!}{\\usebox{\\fitbox}}%',
  '  \\else\\usebox{\\fitbox}\\fi}',
]

export function mergeFile(plan: Plan) {
  const { design, list, words, colour, logo } = plan
  const people = peopleOf(plan)
  const columns = columnsOf(plan)
  const argument = (column: number) => `#${columns.indexOf(column) + 1}`
  const tex = (text: string) => withFields(text, list.heads, toTex, argument)
  // a line of fields alone may be empty for somebody, and \\ cannot end nothing
  const startLines = (lines: string[]) =>
    lines.map((line, i) =>
      i === 0 && lines.length > 1 && /^(?:\{\{[^{}]*\}\}\s*)+$/.test(line)
        ? `\\leavevmode ${tex(line)}`
        : tex(line)
    )
  const allWords = [
    ...usedWords(plan),
    ...people.flatMap(row => columns.map(column => row[column])),
  ].join('\n')
  const signers = signersOf(words.signers)
  const picture = (height: number) =>
    logo ? `\\includegraphics[height=${height}mm]{${logo}}` : ''

  const command = {
    certificate: 'certificate',
    rank: 'certificate',
    tags: 'nametag',
    letter: 'oneletter',
  }[design]
  const how = `% \\${command}${columns
    .map(column => `{${list.heads[column].replace(/[%\n]/g, ' ')}}`)
    .join('')}`
  const begin = `\\newcommand{\\${command}}[${columns.length}]{%`

  const lines: string[] = []
  const head = (title: string, notes: string[], options: string) =>
    lines.push(
      `% ${title}, one for each person in the list at the end of this file.`,
      ...notes,
      `\\documentclass[${options}]{article}`
    )

  if (design === 'certificate' || design === 'rank') {
    head('Certificates', ISSUED, '12pt')
    lines.push(
      '\\usepackage[a4paper,landscape,margin=24mm]{geometry}',
      ...fontLines(allWords, plan.isLua),
      '\\usepackage{graphicx,tikz}',
      `\\definecolor{main}{HTML}{${COLOURS[colour]}}`,
      '\\pagestyle{empty}',
      '\\setlength{\\parindent}{0pt}',
      '',
      '% The border, drawn once and then put on every page',
      '\\newsavebox{\\border}',
      '\\sbox{\\border}{\\begin{tikzpicture}[x=1mm,y=1mm]',
      '  \\useasboundingbox (0,0) rectangle (297,210);',
      '  \\draw[main,line width=1.6mm] (10,10) rectangle (287,200);',
      '  \\draw[main,line width=0.3mm] (13.5,13.5) rectangle (283.5,196.5);',
      '  \\foreach \\x/\\y/\\a in {10/10/0,287/10/90,287/200/180,10/200/270}',
      '    \\fill[main,shift={(\\x,\\y)},rotate=\\a]',
      '      (0,0) -- (16,0) arc (0:90:16) -- cycle;',
      '  \\foreach \\x/\\y/\\a in {10/10/0,287/10/90,287/200/180,10/200/270}',
      '    \\draw[white,line width=0.5mm,shift={(\\x,\\y)},rotate=\\a]',
      '      (12.5,0) arc (0:90:12.5);',
      '\\end{tikzpicture}}',
      '\\AddToHook{shipout/background}{%',
      '  \\put(0pt,-\\paperheight){\\usebox{\\border}}}',
      '',
      ...FIT
    )
    if (signers.length > 0) {
      const width = signers.length > 3 ? 54 : 62
      lines.push(
        '',
        '% \\signature{name}{role}: an empty line to sign by hand',
        `\\newcommand{\\signature}[2]{\\parbox[t]{${width}mm}{\\centering`,
        `  \\rule{${width - 8}mm}{0.3mm}\\\\[1mm]`,
        `  \\fit{${width}mm}{#1}\\\\ \\fit{${width}mm}{\\small #2}}}`
      )
    }
    lines.push('', how, begin)
    lines.push('  \\parbox[c][\\textheight][s]{\\textwidth}{\\centering')
    const small = '\\fontsize{15}{21}\\selectfont'
    if (logo) lines.push(`    ${picture(20)}\\par\\vspace{3mm}`)
    if (words.organiser.trim()) {
      lines.push(
        `    \\fit{\\textwidth}{\\fontsize{18}{22}\\selectfont ${tex(words.organiser.trim())}}\\par`
      )
    }
    lines.push(
      '    \\vspace{\\stretch{1}}',
      '    \\fit{\\textwidth}{\\color{main}\\bfseries\\fontsize{38}{44}\\selectfont',
      `      ${tex(words.title.trim())}}\\par`,
      '    \\vspace{4mm}{\\color{main}\\rule{60mm}{0.5mm}}\\par'
    )
    if (design === 'rank' && plan.rank != null) {
      lines.push(
        '    \\vspace{5mm}',
        '    \\colorbox{main}{\\color{white}\\bfseries\\fontsize{18}{22}\\selectfont',
        `      \\hspace{6mm}\\fit{120mm}{\\strut ${argument(plan.rank)}}\\hspace{6mm}}\\par`
      )
    }
    lines.push('    \\vspace{\\stretch{1}}')
    if (words.lead.trim()) {
      lines.push(`    {\\itshape ${small} ${tex(words.lead.trim())}\\par}`)
    }
    lines.push(
      '    \\vspace{4mm}',
      `    \\fit{210mm}{\\bfseries\\fontsize{32}{38}\\selectfont\\strut ${argument(plan.name)}}\\par`,
      '    \\vspace{4mm}'
    )
    const paragraphs = paragraphsOf(words.text)
    if (paragraphs.length > 0) {
      lines.push(`    \\parbox{205mm}{\\centering${small}`)
      paragraphs.forEach((paragraph, i) =>
        lines.push(
          ...wrap(
            startLines(paragraph).join('\\\\ ') +
              (i < paragraphs.length - 1 ? '\\par' : '}\\par'),
            '      '
          )
        )
      )
    }
    lines.push('    \\vspace{\\stretch{2}}')
    if (signers.length > 0) {
      lines.push(
        `    \\hfill${signers
          .map(
            ({ name, role }) =>
              `%\n    \\signature{${tex(name)}}{${tex(role)}}\\hfill`
          )
          .join('')}\\null\\par`
      )
    }
    if (words.date.trim()) {
      lines.push(`    \\vspace{5mm}{\\small ${tex(words.date.trim())}}\\par`)
    }
    lines.push('  }\\clearpage}')
  } else if (design === 'tags') {
    head('Name tags, 8 on a page to cut out', ISSUED, '12pt')
    lines.push(
      '\\usepackage[a4paper,hmargin=14.9mm,vmargin=18.4mm]{geometry}',
      ...fontLines(allWords, plan.isLua),
      '\\usepackage{graphicx,tikz}',
      `\\definecolor{main}{HTML}{${COLOURS[colour]}}`,
      '\\pagestyle{empty}',
      '\\setlength{\\parindent}{0pt}',
      '\\setlength{\\topskip}{0pt}',
      '',
      '% The card, drawn once: a line to cut along and a band of colour',
      '\\newsavebox{\\card}',
      '\\sbox{\\card}{\\begin{tikzpicture}[x=1mm,y=1mm]',
      '  \\useasboundingbox (0,0) rectangle (90,65);',
      '  \\draw[black!35,dashed,line width=0.2mm] (0,0) rectangle (90,65);',
      '  \\fill[main] (0,48) rectangle (90,65);',
      '  \\fill[main] (0,0) rectangle (90,3);',
      '\\end{tikzpicture}}',
      '',
      ...FIT,
      '',
      how,
      begin,
      '  \\leavevmode\\rlap{\\usebox{\\card}}%',
      '  \\begin{minipage}[b][65mm][t]{90mm}\\centering',
      `    \\parbox[c][17mm][c]{${logo ? 84 : 80}mm}{\\centering\\color{white}%`
    )
    if (logo) {
      lines.push(
        `      \\raisebox{-4.4mm}{\\colorbox{white}{${picture(11)}}}\\hfill`
      )
    }
    lines.push(
      `      \\fit{${logo ? 56 : 80}mm}{\\bfseries\\fontsize{15}{18}\\selectfont`,
      `        ${tex(words.event.trim())}}${logo ? '\\hfill\\null' : ''}}\\par`,
      '    \\vspace{\\stretch{1}}',
      `    \\fit{80mm}{\\bfseries\\fontsize{23}{28}\\selectfont\\strut ${argument(plan.name)}}\\par`
    )
    plan.below.forEach(column =>
      lines.push(
        `    \\vspace{1.5mm}\\fit{80mm}{\\fontsize{13}{16}\\selectfont\\strut ${argument(column)}}\\par`
      )
    )
    lines.push(
      '    \\vspace{\\stretch{1.2}}',
      '    \\vspace{3mm}',
      '  \\end{minipage}\\allowbreak\\ignorespaces}'
    )
  } else {
    head('Letters', [], '11pt')
    lines.push(
      '\\usepackage[a4paper,margin=25mm]{geometry}',
      ...fontLines(allWords, plan.isLua),
      ...(logo ? ['\\usepackage{graphicx}'] : []),
      '\\pagestyle{empty}',
      '\\setlength{\\parindent}{0pt}',
      '\\setlength{\\parskip}{2.5mm}',
      '',
      '% A line of the address, left out when there is nothing in it',
      '\\newcommand{\\addressline}[1]{%',
      '  \\if\\relax\\detokenize{#1}\\relax\\else #1\\par\\fi}',
      '',
      how,
      begin
    )
    if (logo) lines.push(`  ${picture(18)}\\par`)
    const from = [...linesOf(words.from), ...linesOf(words.date)]
    if (from.length > 0) {
      lines.push(
        '  \\begin{flushright}',
        ...startLines(from).map(
          (line, i) => `    ${line}${i < from.length - 1 ? '\\\\' : ''}`
        ),
        '  \\end{flushright}'
      )
    }
    const to = linesOf(words.to)
    if (to.length > 0) {
      lines.push(
        '  {\\setlength{\\parskip}{0pt}%',
        ...to.map(line => `  \\addressline{${tex(line)}}%`),
        '  }\\vspace{5mm}'
      )
    }
    if (words.subject.trim()) {
      lines.push(`  \\textbf{${tex(words.subject.trim())}}\\par\\vspace{2mm}`)
    }
    for (const paragraph of paragraphsOf(words.letter)) {
      lines.push(...wrap(`${startLines(paragraph).join('\\\\ ')}\\par`, '  '))
    }
    const closing = linesOf(words.closing)
    if (closing.length > 0) {
      const [first, ...rest] = startLines(closing)
      lines.push(
        '  \\vspace{5mm}',
        rest.length > 0
          ? `  ${first}\\\\[16mm] % room to sign by hand`
          : `  ${first}`,
        ...rest.map(
          (line, i) => `  ${line}${i < rest.length - 1 ? '\\\\' : ''}`
        )
      )
    }
    lines.push('  \\clearpage}')
  }

  lines.push(
    '',
    '\\begin{document}',
    ...(design === 'tags' ? ['\\raggedright\\setlength{\\lineskip}{0pt}'] : []),
    ...people.map(
      row =>
        `\\${command}${columns.map(column => `{${toTex(row[column])}}`).join('')}`
    ),
    '\\end{document}',
    ''
  )
  return lines.join('\n')
}

/** One text of the plan as the person in `row` reads it */
export const wordsFor = (text: string, plan: Plan, row: string[]) =>
  filled(text, plan.list.heads, row)
