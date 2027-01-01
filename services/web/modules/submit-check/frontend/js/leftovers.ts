// Text that came with a template and is still there. The sentences are those
// of this portal's own templates (modules/iitmandi-templates/templates and
// app/templates/project_files), which a test reads to keep this list complete.
import { argumentAt } from './document-text'

export type Leftover = {
  pos: number
  /** what to show of it */
  text: string
  kind: 'field' | 'sentence' | 'filler' | 'number'
}

// Short fields. In braces only the whole content counts, so that a
// certificate with the words "Title of the Thesis:" is no false alarm.
const WHOLE_FIELDS = [
  'Title of the Thesis',
  'Title of the Project',
  'Title of the Presentation',
  'Title of the Research Poster',
  'Title of the Internship Project',
  'Title of the Paper: What Was Studied and What Was Found',
  'Name of the Journal',
  'Your Paper',
  'Your Title',
  'Title',
  'You',
  'Author',
  'Name',
  'The Universe',
  'Seminar, synopsis or project review',
]

const FIELDS = [
  'Your Name',
  'Your Full Name',
  'Your name',
  'First Student',
  'Second Student',
  'Third Student',
  'First Author, Second Author and Supervisor Name',
  'Supervisor Name',
  'Co-supervisor Name',
  'Instructor Name',
  'Faculty Mentor',
  'Faculty Name',
  'Hostel Name',
  'Company Name',
  'Your Programme',
  'University Name',
  'Company Mentor',
  'Second Author',
  'Second Institute',
  ': Project Title',
  'Firstname Lastname',
  'Author, Title, Venue, Year.',
  'keyword one, keyword two',
  '98765 43210',
  'github.com/username',
  'D00000',
  'Baseline & 81.2 & 12.4',
  'Accuracy (\\%) & 90 & 92.5',
]

const SENTENCES = [
  // thesis
  'This chapter shows how to use the template.',
  'Replace it with your own text.',
  'Upload image files to the project',
  'A figure with a caption. Captions go below figures.',
  'A table with a caption. Captions go above tables.',
  'Number the equations you refer to, such as',
  'Submit a plagiarism report with the thesis.',
  'Summarise the contributions of the thesis and the directions it opens.',
  'Derivations, data and additional results that would interrupt the main text.',
  'State the problem, why it matters, what you did and what you found',
  'Thank your supervisor, the members of your doctoral committee',
  'Your Name, Co-author Name. Title of the',
  // project report
  'Thank your mentor, the course instructors, the lab staff',
  'Summarise the problem, your approach, the result and what it means',
  'Describe the problem, who it matters to, and the goals of the project.',
  'Explain the design, the alternatives you considered',
  'Replace with a block diagram or a photo of the prototype.',
  'Describe what you built: hardware, software, experiments',
  'and discuss what they show.',
  'State what was achieved, the limitations, and what could be done next.',
  // lab report, assignment
  'Explain the sources of error, the precautions taken and what you learned.',
  'First part of the question.',
  'Second part of the question.',
  'Answer to the first part.',
  'Answer to the second part',
  // letter
  'State the purpose of the letter in the first paragraph.',
  'Give the details the reader needs to act on it',
  'Close with the action you are asking for, and thank the reader.',
  'Copy of the relevant document.',
  // resume
  'What you built, with a measurable result',
  'Tools and technologies used.',
  'The problem, your approach and the outcome.',
  'Award, competition rank or scholarship, with the year.',
  'Role, club or society, IIT Mandi (year)',
  'Sports, cultural activities, volunteering.',
  // internship report
  'Place for the certificate of the company',
  'Thank your mentor, the team you worked with',
  'Say in one page where you worked, what the task was',
  'Describe what the company makes or does, for whom',
  'Explain which team you joined, what it is responsible for',
  'State the problem you were given and why the company wants it',
  'First goal, in a form that can be checked at the end.',
  'What was agreed to be left out.',
  'Explain how you went about the task, which tools you used',
  'Describe the result so that a student of your year can follow it.',
  'Compare the state before and after your work, as in',
  'Name one or two things that went wrong',
  'Write honestly about what you would plan or ask earlier',
  'Say whether the goals were reached, what the company will do',
  // research proposal
  'Say what the problem is, what is not known about it',
  'Describe the field in a few paragraphs and what has been done',
  'Say in one paragraph what is missing',
  'To measure or find out something that can be checked.',
  'To design or build something on the basis of',
  'To test it against the best known method.',
  'For each objective, explain what you will do',
  'Say here also whether the work needs the approval',
  'Give a reason for every large item.',
  'Say what will exist at the end: data',
  // statement of purpose
  'Begin with the question or the problem that you want to work on',
  'Name the courses that prepared you for this work',
  'Describe your best project in detail: the problem',
  'If you have a second project or an internship, describe it',
  'Explain why this programme fits.',
  'Say what you plan to do after the degree',
  'Close with what you bring to the group',
  // journal paper
  'Begin with one sentence on the field',
  'Start with the problem and say who it matters to.',
  'End the introduction with what this paper adds.',
  'the first thing that is new, in one line',
  'the second thing that is new',
  'Describe the material, the equipment and the steps in the order',
  'Give the main result first.',
  'A caption says what is shown and what the reader should see',
  'Answer the question of the introduction. Compare your numbers',
  'Repeat the answer in two or three sentences, without new facts.',
  'Say where the data and the code can be found',
  'Say who had the idea, who did the experiments',
  'Thank the people who helped and name the funding agency',
  // sample data in the new templates
  '(sample notes)',
  '(sample entry)',
  '(sample entries)',
  '(sample numbers)',
  '(sample data)',
  '(sample)',
  // slides, poster
  'State the problem in one sentence.',
  'Say why it matters, and to whom.',
  'the one thing the audience should remember.',
  'Put the main insight here.',
  'A short worked example.',
  '\\item What was done.',
  '\\item What was found.',
  '\\item What it means.',
  '\\item What comes next.',
  'State the problem, why it matters, and the question the work answers.',
  'Keep each block short: a poster is read from two metres away.',
  'Describe the approach in a few sentences and one diagram.',
  // example projects
  'Your abstract.',
  'Your introduction goes here',
  'Simply start writing your document and use the Recompile button',
  'you can find various project settings',
  'Simply use the section and subsection commands',
  'First you have to upload the image file from your computer',
  'Note that your figure will automatically be placed',
  'This frog was uploaded via the file-tree menu.',
  'You can add it to any document with Insert',
  'Use the table and tabular environments for basic tables',
  'An example table.',
  'Comments can be added to your project by highlighting some text',
  'You can make lists with automatic numbering',
  'is great at typesetting mathematics.',
  "Usually the template you're using will have the page margins",
  'supports many different languages, including multiple',
  'You can simply upload a',
  'There is a theory which states that if ever anyone discovers',
  'I always thought something was fundamentally wrong with the universe',
]

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const flexible = (phrase: string) => phrase.split(' ').map(escape).join('\\s+')
const either = (phrases: string[]) =>
  // the longest first, as the first one that fits wins
  [...phrases]
    .sort((a, b) => b.length - a.length)
    .map(flexible)
    .join('|')

const LEFTOVER = new RegExp(
  [
    `(?<sentence>${either(SENTENCES)})`,
    `(?<![\\p{L}\\d])(?<field>${either(FIELDS)})(?![\\p{L}\\d])`,
    `(?<=[{[]\\s*)(?<whole>${either(WHOLE_FIELDS)})(?=\\s*[}\\]])`,
    // Made for trying out a layout
    '(?<filler>\\\\(?:lipsum|[bB]lindtext|[bB]linddocument|[bB]lind(?:itemize|enumerate|description)|Blindtext|kant|Kant)(?![a-zA-Z])|Lorem\\s+ipsum(?:\\s+dolor)?|(?<=\\{)example-(?:image|grid)[\\w-]*(?=\\}))',
    // [Your department], <your name here>
    '(?<hole>\\[(?:Your|Insert|Enter|Write|Add)\\s[^\\][{}\\\\=]{2,50}\\]|<(?:[Yy]our|[Ii]nsert|[Ee]nter)\\s[^<>{}\\\\=]{2,50}>|(?:Your|(?:[Ii]nsert|[Ee]nter|[Ww]rite|[Aa]dd)\\s+your)\\s+(?:\\p{L}+\\s+){1,2}(?:goes\\s+)?here(?=[.!\\]})]))',
    '(?<![\\p{L}\\d@])(?<number>[Bb](?:25001|22001|2100[123]))(?![\\d])',
  ].join('|'),
  'gu'
)

// \title and friends, where a whole field is the value and not a heading
const TABLE_HEADINGS = new Set(['Title', 'Author', 'Name'])
const NAMING =
  /\\(?:title|author|newcommand\s*\{\\[a-zA-Z]*(?:title|name|author)[a-zA-Z]*\}|(?:re)?newcommand\\[a-zA-Z]*(?:title|name|author)[a-zA-Z]*)\s*(?:\[[^\]]*\]\s*)?[{[]\s*$/

export function findLeftovers(text: string): Leftover[] {
  const found: Leftover[] = []
  for (const match of text.matchAll(LEFTOVER)) {
    const { sentence, whole, filler, hole, number } = match.groups!
    const pos = match.index
    if (whole && TABLE_HEADINGS.has(whole)) {
      if (!NAMING.test(text.slice(Math.max(0, pos - 80), pos))) continue
    }
    // The [option] of a command is no text
    if (
      hole?.startsWith('[') &&
      /(?:\\[a-zA-Z]+\*?|\})\s*$/.test(text.slice(Math.max(0, pos - 30), pos))
    ) {
      continue
    }
    // The sentence to its end, so that it is easy to recognise
    const rest = sentence
      ? /^[^\n.\\{}]*(?:\n(?!\s*\n)[^\n.\\{}]*)?/.exec(
          text.slice(pos + match[0].length, pos + match[0].length + 90)
        )![0]
      : ''
    const all = /\.$/.test(match[0]) ? match[0] : match[0] + rest
    const shown = (all.startsWith('\\item') ? all.slice(5) : all)
      .replace(/^:/, '')
      .replace(/\s+/g, ' ')
      .trim()
    found.push({
      pos,
      text: shown,
      kind: number
        ? 'number'
        : filler
          ? 'filler'
          : sentence
            ? 'sentence'
            : 'field',
    })
  }
  return found
}

const NOTE_COMMAND =
  /\\(todo|missingfigure|fixme|FIXME|fxnote|fxwarning|fxerror|fxfatal|listoftodos)(?![a-zA-Z@])/g
const NOTE_WORD =
  /(?<![\p{L}\d\\:_-])(?:TODO|FIXME)(?![\p{L}\d_-])|(?<=[([&]\s*)TBD(?=\s*[)\]&\\])/gu
// In the name of a label, a source or a file it is no note
const IN_NAME =
  /\\(?:label|input|include[a-zA-Z]*|[a-zA-Z]*(?:ref|cite|gls|ac)[a-zA-Z]*)\*?\s*(?:\[[^\]]*\]\s*)*\{[^{}]*$/

/** Notes to oneself that are printed: \todo{...} or the word TODO */
export function findPrintedNotes(text: string) {
  const notes: {
    pos: number
    text: string
    kind: 'todo' | 'list' | 'missing-figure'
  }[] = []
  const covered: [number, number][] = []
  const closeCache = {
    '}': { from: 0, pos: -2 },
    ']': { from: 0, pos: -2 },
  }
  for (const match of text.matchAll(NOTE_COMMAND)) {
    const after = match.index + match[0].length
    const kind =
      match[1] === 'listoftodos'
        ? 'list'
        : match[1] === 'missingfigure'
          ? 'missing-figure'
          : 'todo'
    const inner = kind === 'list' ? null : argumentAt(text, after, closeCache)
    covered.push([match.index, inner?.end ?? after])
    notes.push({ pos: match.index, text: inner?.text ?? '', kind })
  }
  let coverAt = 0
  let lineEnd = -2
  for (const match of text.matchAll(NOTE_WORD)) {
    const at = match.index
    while (coverAt < covered.length && covered[coverAt][1] <= at) coverAt++
    if (coverAt < covered.length && at >= covered[coverAt][0]) continue
    if (IN_NAME.test(text.slice(Math.max(0, at - 120), at))) continue
    if (lineEnd < at) lineEnd = text.indexOf('\n', at)
    const end = lineEnd < 0 || lineEnd - at > 200 ? at + 200 : lineEnd
    notes.push({
      pos: at,
      text: text.slice(at, end).replace(/\}+\s*$/, ''),
      kind: 'todo',
    })
  }
  return notes.sort((a, b) => a.pos - b.pos)
}

/** What a comment such as "% TODO: add the units" reminds of, or null */
export function noteInComment(comment: string) {
  const match =
    /(?<![\p{L}\d\\])(?:TODO|FIXME|XXX|TBD)(?![\p{L}\d])|(?<![\p{L}\d\\])(?:to-?do|fix ?me)(?=\s*:)/iu.exec(
      comment
    )
  // In small letters only with a colon: "what to do" is no note
  if (!match) return null
  const isCapital = /^(?:TODO|FIXME|XXX|TBD)$/.test(match[0])
  if (
    !isCapital &&
    !/^\s*:/.test(comment.slice(match.index + match[0].length))
  ) {
    return null
  }
  return comment.replace(/^[%\s]+/, '').trim()
}
