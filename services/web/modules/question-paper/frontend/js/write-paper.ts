// The paper as one LaTeX file for the exam class
import {
  hasPackage,
  maskComments,
} from '../../../page-setup/frontend/js/preamble'
import { linesForHindi } from '../../../hindi-typing/frontend/js/hindi-setup'
import {
  Group,
  groupsOf,
  hasParts,
  inVersion,
  LETTERS,
  Paper,
  Question,
  Ranks,
  Space,
  totalMarks,
} from './paper'
import {
  hasHindi,
  hasVerbatim,
  latexLines,
  TextProblem,
  typedLine,
  typedToLatex,
} from './typed-text'

export type Place = {
  /** A question, part, option or section, or 'heading' */
  id: string
  field: string
}
export type Problem = Place & { problem: TextProblem }

const PACKAGES = ['amsmath', 'amssymb', 'graphicx']

export const MADE_HERE =
  '% Made with the tool Question paper. Open it on this file to change the paper.'
export const SOLUTIONS_COMMENT =
  '% The solutions print when the next line has no % at its start'
const versionsComment = (versions: number) =>
  `% Version to print: change the letter to ${LETTERS.slice(0, versions - 1).join(', ')} or ${LETTERS[versions - 1]}`

const SECTION_LINES = [
  '\\newcommand{\\papersection}[2]{\\fullwidth{\\let\\par\\endgraf',
  '  \\textbf{\\large #1}\\par #2\\par}}',
]

/** Puts questions and options in the order of the version, and keeps the key */
export const MIX_START =
  '% Mixes questions and options, and keeps the answer key'
export const MIX_LINES = String.raw`\ExplSyntaxOn
\seq_new:N \g_paper_questions_seq
\seq_new:N \g_paper_options_seq
\seq_new:N \g_paper_key_seq
\seq_new:N \l_paper_order_seq
\cs_new_protected:Npn \paper_mix:Nn #1#2
  {
    \prop_set_from_keyval:Nn \l_tmpa_prop {#2}
    \seq_clear:N \l_paper_order_seq
    \exp_args:NNo \prop_get:NnNTF \l_tmpa_prop { \paperversion } \l_tmpa_tl
      { \seq_set_split:NnV \l_paper_order_seq { ~ } \l_tmpa_tl }
      {
        \int_step_inline:nn { \seq_count:N #1 }
          { \seq_put_right:Nn \l_paper_order_seq {##1} }
      }
    \seq_map_inline:Nn \l_paper_order_seq { \seq_item:Nn #1 {##1} }
  }
\NewDocumentEnvironment { mixedquestions } { m }
  { \seq_gclear:N \g_paper_questions_seq }
  { \paper_mix:Nn \g_paper_questions_seq {#1} }
\NewDocumentCommand \mixedquestion { +m }
  { \seq_gput_right:Nn \g_paper_questions_seq {#1} \ignorespaces }
\NewDocumentEnvironment { mixedoptions } { O{choices} m }
  { \seq_gclear:N \g_paper_options_seq }
  { \begin{#1} \paper_mix:Nn \g_paper_options_seq {#2} \end{#1} }
\NewDocumentCommand \option { +m }
  { \seq_gput_right:Nn \g_paper_options_seq { \choice #1 } \ignorespaces }
\NewDocumentCommand \rightoption { +m }
  {
    \seq_gput_right:Nn \g_paper_options_seq
      { \CorrectChoice \addkey{\thechoice} #1 }
    \ignorespaces
  }
\NewDocumentCommand \addkey { m }
  {
    \seq_gput_right:Nx \g_paper_key_seq
      { \exp_not:N \mbox { \thequestion .~ \exp_not:N \textbf {#1} } }
    \ignorespaces
  }
\NewDocumentCommand \answerkey { } { \seq_use:Nn \g_paper_key_seq { \quad } }
\ExplSyntaxOff`

/** "3 1 2" for a list that starts with its third thing in this version */
const orders = (
  list: { ranks: Ranks; text: string }[],
  versions: number,
  pinsLast = false
) =>
  LETTERS.slice(1, versions)
    .map(
      (letter, index) =>
        `${letter} = ${inVersion(list, index + 1, pinsLast)
          .map(item => list.indexOf(item) + 1)
          .join(' ')}`
    )
    .join(', ')

const marksCode = (marks: number) =>
  marks === 0
    ? ''
    : `[${Math.floor(marks) || ''}${Number.isInteger(marks) ? '' : '\\half'}]`

class Writer {
  lines: string[] = []
  problems: Problem[] = []

  constructor(private paper: Paper) {}

  /** The LaTeX of a field; its problem goes on the list */
  text(typed: string, place: Place, oneLine = false, isInArgument = false) {
    const { tex, problem } = (oneLine ? typedLine : typedToLatex)(typed)
    const found =
      problem ?? (isInArgument && hasVerbatim(tex) ? 'verbatim' : null)
    if (found) this.problems.push({ ...place, problem: found })
    return tex
  }

  add(tex: string, indent = '') {
    this.lines.push(...latexLines(tex, indent))
  }

  /** A command such as \question[2] with the text after it */
  item(command: string, tex: string, indent = '') {
    const isBlock = tex.startsWith('\\begin')
    const needsGuard = tex.startsWith('[') && !command.endsWith(']')
    this.add(
      `${command}${needsGuard ? '{}' : ''}${tex ? (isBlock ? '\n' : ' ') : ''}${tex}`,
      indent
    )
  }

  space({ look, cm }: Space, solution: string, indent: string) {
    const size = `${cm}cm`
    if (!solution) {
      const empty = {
        none: '',
        blank: `\\vspace{${size}}`,
        lines: `\\fillwithlines{${size}}`,
        box: `\\makeemptybox{${size}}`,
      }[look]
      if (empty) this.lines.push(indent + empty)
      return
    }
    const name = {
      none: 'solution',
      blank: 'solution',
      lines: 'solutionorlines',
      box: 'solutionorbox',
    }[look]
    this.lines.push(
      `${indent}\\begin{${name}}${look === 'none' ? '' : `[${size}]`}`
    )
    this.add(solution, `${indent}  `)
    this.lines.push(`${indent}\\end{${name}}`)
  }

  question(question: Question, isInArgument: boolean) {
    const { versions, mixOptions } = this.paper
    const isMixed = versions > 1
    const { id, kind } = question
    const field = (name: string) => ({ id, field: name })
    const body = this.text(question.text, field('text'), false, isInArgument)
    const solution = this.text(
      question.solution,
      field('solution'),
      false,
      isInArgument
    )
    if (hasParts(question)) {
      this.item('\\question', body)
      this.lines.push('\\begin{parts}')
      for (const part of question.parts) {
        const at = (field: string) => ({ id: part.id, field })
        this.item(
          `\\part${marksCode(part.marks)}`,
          this.text(part.text, at('text'), false, isInArgument),
          '  '
        )
        this.space(
          part.space,
          this.text(part.solution, at('solution'), false, isInArgument),
          '  '
        )
      }
      this.lines.push('\\end{parts}')
      this.space({ look: 'none', cm: 0 }, solution, '')
      return
    }
    this.item(`\\question${marksCode(question.marks)}`, body)
    if (kind === 'open') {
      this.space(question.space, solution, '')
      return
    }
    if (kind === 'truefalse') {
      const [first, second] = question.isTrue
        ? ['\\CorrectChoice', '\\choice']
        : ['\\choice', '\\CorrectChoice']
      this.lines.push(
        '\\par\\begin{oneparcheckboxes}',
        `  ${first} True`,
        `  ${second} False`,
        `\\end{oneparcheckboxes}${
          isMixed ? `\\addkey{${question.isTrue ? 'True' : 'False'}}` : ''
        }`
      )
    }
    if (kind === 'choice')
      this.options(question, isMixed, isMixed && mixOptions)
    this.space({ look: 'none', cm: 0 }, solution, '')
  }

  options(question: Question, isMixed: boolean, hasOrders: boolean) {
    const { options, inOneRow } = question
    const env = inOneRow ? 'oneparchoices' : 'choices'
    const start = inOneRow ? '\\par' : ''
    this.lines.push(
      isMixed
        ? `${start}\\begin{mixedoptions}${inOneRow ? '[oneparchoices]' : ''}{${
            hasOrders ? orders(options, this.paper.versions, true) : ''
          }}`
        : `${start}\\begin{${env}}`
    )
    for (const { id, text, isRight } of options) {
      const tex = this.text(text, { id, field: 'text' }, false, isMixed)
      if (isMixed) {
        this.add(`${isRight ? '\\rightoption' : '\\option'}{${tex}}`, '  ')
      } else this.item(isRight ? '\\CorrectChoice' : '\\choice', tex, '  ')
    }
    this.lines.push(`\\end{${isMixed ? 'mixedoptions' : env}}`)
  }

  group({ section, questions }: Group) {
    const { versions, mixQuestions } = this.paper
    if (section) {
      const place = (field: string) => ({ id: section.id, field })
      this.lines.push('')
      this.add(
        `\\papersection{${this.text(section.title, place('title'), true)}}{${this.text(
          section.note,
          place('note'),
          true
        )}}`
      )
    }
    const isMixed = versions > 1 && mixQuestions && questions.length > 1
    if (isMixed) {
      this.lines.push(
        '',
        `\\begin{mixedquestions}{${orders(questions, versions)}}`
      )
    }
    for (const question of questions) {
      this.lines.push('')
      if (isMixed) this.lines.push('\\mixedquestion{%')
      this.question(question, isMixed)
      if (isMixed) this.lines[this.lines.length - 1] += '}'
    }
    if (isMixed) this.lines.push('', '\\end{mixedquestions}')
  }
}

/** The whole file, and the fields that could not be written as they are */
export function writePaper(paper: Paper): {
  code: string
  problems: Problem[]
} {
  const { heading, versions } = paper
  const writer = new Writer(paper)
  const isMixed = versions > 1
  const line = (field: keyof typeof heading) =>
    writer.text(String(heading[field]), { id: 'heading', field }, true)
  const course = line('course')
  const title = line('title')
  const date = line('date')
  const time = line('time')
  const marks = line('marks') || (totalMarks(paper) > 0 ? '\\numpoints' : '')
  const instructions = heading.instructions
    .split('\n')
    .filter(text => text.trim())
    .map(text =>
      writer.text(text, { id: 'heading', field: 'instructions' }, true)
    )

  const front = ['']
  if (course || title) {
    front.push('\\begin{center}')
    if (course) front.push('  {\\large\\papercourse\\par}')
    if (title) front.push('  {\\Large\\bfseries\\papertitle\\par}')
    if (isMixed) front.push('  {\\large Version \\paperversion\\par}')
    front.push('\\end{center}')
  } else if (isMixed) front.push('\\noindent Version \\paperversion\\par')
  const facts = [
    date && 'Date: \\paperdate',
    time && 'Time: \\papertime',
    marks && 'Maximum marks: \\papermarks',
  ].filter(Boolean)
  if (facts.length > 0) {
    front.push(
      `\\noindent ${facts.join(' \\hfill ')}`,
      '\\par\\smallskip\\hrule\\medskip'
    )
  }
  if (heading.hasNameLine) {
    front.push(
      '\\smallskip',
      '\\noindent Name: \\hrulefill\\quad Roll number: \\makebox[4cm]{\\hrulefill}',
      '\\par\\medskip'
    )
  }
  if (instructions.length > 0) {
    front.push(
      '\\noindent\\textbf{Instructions}',
      '\\begin{itemize}',
      '  \\setlength{\\itemsep}{0pt}'
    )
    for (const text of instructions) {
      front.push(
        ...latexLines(`\\item${text.startsWith('[') ? '{}' : ''} ${text}`, '  ')
      )
    }
    front.push('\\end{itemize}')
  }

  for (const group of groupsOf(paper)) writer.group(group)
  const body = writer.lines
  const hasSections = paper.items.some(({ type }) => type === 'section')
  const all = [course, title, date, time, marks, ...front, ...body].join('\n')
  const own = maskComments(paper.preamble)
  const hasOwnFonts = /\{[^{}]*(?:polyglossia|fontspec)[^{}]*\}/.test(own)
  const start = `\\documentclass[${paper.classOptions}]{exam}`
  const packages = PACKAGES.filter(
    name =>
      !hasPackage(`${start}\n${paper.preamble}\n\\begin{document}`, [name])
  )
  const running = title ? '\\papertitle' : course ? '\\papercourse' : ''
  const names: [string, string][] = [
    ['papercourse', course],
    ['papertitle', title],
    ['paperdate', date],
    ['papertime', time],
    ['papermarks', marks],
  ]

  const lines = [
    start,
    ...(hasHindi(all) && !hasOwnFonts ? linesForHindi(start) : []),
    ...(packages.length > 0 ? [`\\usepackage{${packages.join(',')}}`] : []),
    ...(paper.preamble.trim() ? [paper.preamble.trim()] : []),
    '',
    MADE_HERE,
    '',
    SOLUTIONS_COMMENT,
    paper.withSolutions ? '\\printanswers' : '% \\printanswers',
    '',
    ...(isMixed
      ? [
          versionsComment(versions),
          `\\newcommand{\\paperversion}{${LETTERS[Math.min(paper.printed, versions - 1)]}}`,
          '',
        ]
      : []),
    ...names.flatMap(([name, tex]) =>
      tex ? [`\\newcommand{\\${name}}{${tex}}`] : []
    ),
    '',
    '\\pagestyle{headandfoot}',
    ...(running || isMixed
      ? [
          `\\runningheader{${running}}{}{${isMixed ? 'Version \\paperversion' : ''}}`,
        ]
      : []),
    '\\firstpagefooter{}{Page \\thepage\\ of \\numpages}{}',
    '\\runningfooter{}{Page \\thepage\\ of \\numpages}{}',
    // not over what somebody chose by hand in the preamble
    ...(/\\(?:no)?points(?:in|dropped)/.test(own)
      ? []
      : ['\\pointsinrightmargin']),
    ...(/\\(?:no)?(?:boxed|bracketed)points/.test(own)
      ? []
      : ['\\bracketedpoints']),
    ...(hasSections ? SECTION_LINES : []),
    ...(isMixed ? ['', MIX_START, MIX_LINES] : []),
    '',
    '\\begin{document}',
    ...front,
    '',
    '\\begin{questions}',
    ...body,
    '',
    '\\end{questions}',
    ...(isMixed
      ? [
          '',
          '\\ifprintanswers',
          '  \\bigskip\\noindent\\textbf{Answer key, version \\paperversion}\\par',
          '  \\noindent\\answerkey',
          '\\fi',
        ]
      : []),
    '',
    '\\end{document}',
    '',
  ]
  return {
    code: lines.join('\n').replace(/\n{3,}/g, '\n\n'),
    problems: writer.problems,
  }
}
