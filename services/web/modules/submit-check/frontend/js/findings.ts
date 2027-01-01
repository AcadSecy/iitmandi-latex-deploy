// Turns what was read into the short list that the window shows
import type { Place } from '../../../project-map/frontend/js/read-document'
import type { CompileFacts } from './compile-facts'
import type { Report } from './read-report'

export const CHECKS = [
  'pdf',
  'settings',
  'template',
  'notes',
  'questions',
  'pictures',
  'title',
  'abstract',
  'sections',
  'labels',
  'figures',
  'wide',
  'pages',
] as const
export type Check = (typeof CHECKS)[number]

export type Limits = { pages: number | null; abstract: number | null }

/** Which sentence says what it is: see use-words.ts */
export type Reason =
  | 'pdf-none'
  | 'pdf-failed'
  | 'pdf-old'
  | 'pdf-partial'
  | 'pdf-chapter'
  | 'pdf-draft'
  | 'pdf-errors'
  | 'includeonly'
  | 'draft'
  | 'watermark'
  | 'marks'
  | 'template'
  | 'filler'
  | 'number'
  | 'comment'
  | 'todo'
  | 'todo-list'
  | 'missing-figure'
  | 'reference'
  | 'citation'
  | 'typed-question'
  | 'picture'
  | 'picture-case'
  | 'part'
  | 'no-title'
  | 'no-author'
  | 'no-abstract'
  | 'empty-abstract'
  | 'long-abstract'
  | 'empty-section'
  | 'label-twice'
  | 'no-caption'
  | 'no-mention'
  | 'no-caption-mention'
  | 'no-label'
  | 'wide'
  | 'wide-references'
  | 'wide-contents'
  | 'tall'
  | 'too-many-pages'

export type Finding = {
  /** stays the same when lines above it come and go */
  id: string
  check: Check
  reason: Reason
  /** a piece of the document, shown as it is */
  quote: string
  /** numbers and names for the sentence */
  values: Record<string, string | number>
  place: Place | null
  /** can be marked as fine as it is */
  canBeFine: boolean
}

/**
 * clear: looked at, nothing found. look: see the list. wait: needs a new PDF
 * to know. off: does not apply to this document.
 */
export type CheckState = 'clear' | 'look' | 'wait' | 'off'

export type Result = {
  findings: Finding[]
  states: Record<Check, CheckState>
}

const MILLIMETRES = 25.4 / 72.27

export function findFindings(
  report: Report,
  compile: CompileFacts,
  limits: Limits
): Result {
  const findings: Finding[] = []
  const used = new Map<string, number>()
  const add = (
    check: Check,
    reason: Reason,
    place: Place | null,
    quote = '',
    values: Finding['values'] = {},
    key = quote
  ) => {
    // The same words twice in one file are two things
    const base = [reason, place?.path ?? '', key.slice(0, 80)].join('|')
    const times = (used.get(base) ?? 0) + 1
    used.set(base, times)
    findings.push({
      id: times > 1 ? `${base}|${times}` : base,
      check,
      reason,
      place,
      quote,
      values,
      canBeFine: !/^pdf-(?!errors)/.test(reason),
    })
  }
  const states = Object.fromEntries(
    CHECKS.map(check => [check, 'clear'])
  ) as Record<Check, CheckState>
  const { pdf, isComplete, health } = compile

  // ------------------------------------------------------------------- PDF
  if (pdf === 'making') states.pdf = 'wait'
  else if (pdf !== 'ready') add('pdf', `pdf-${pdf}`, null)
  if (compile.errors && pdf !== 'old' && pdf !== 'making') {
    const { count, message, place } = compile.errors
    add('pdf', 'pdf-errors', place, message.slice(0, 160), { count })
  }

  // --------------------------------------------------------- text of its own
  for (const { kind, text, place } of report.settings) {
    add('settings', kind, place, text)
  }
  for (const { kind, text, place } of report.leftovers) {
    add(
      'template',
      kind === 'filler' ? 'filler' : kind === 'number' ? 'number' : 'template',
      place,
      text
    )
  }
  for (const { kind, text, place } of report.notes) {
    add('notes', kind === 'list' ? 'todo-list' : kind, place, text)
  }

  // -------------------------------------------------------- question marks
  const unnamed = health?.limits.some(
    limit => limit.type === 'unnamed-undefined'
  )
  const undefinedKeys = (
    reason: 'reference' | 'citation',
    inText: Report['missingReferences'],
    inLog: NonNullable<typeof health>['references'] | undefined
  ) => {
    const list =
      isComplete && inLog && !unnamed
        ? inLog.map(({ key, occurrences }) => {
            const places = inText.find(item => item.key === key)?.places
            const known = occurrences.find(at => at.projectPath && at.line)
            return {
              key,
              times: places?.length ?? occurrences.length,
              place:
                places?.[0] ??
                (known
                  ? { path: known.projectPath!, line: known.line! }
                  : null),
            }
          })
        : inText.map(({ key, places }) => ({
            key,
            times: places.length,
            place: places[0],
          }))
    for (const { key, times, place } of list) {
      add('questions', reason, place, key, { times: Math.max(1, times) })
    }
  }
  undefinedKeys('reference', report.missingReferences, health?.references)
  undefinedKeys('citation', report.missingCitations, health?.citations)
  for (const { text, place } of report.typedQuestions) {
    add('questions', 'typed-question', place, text)
  }

  // --------------------------------------------------- pictures and chapters
  for (const { text, place } of report.missingParts) {
    add('pictures', 'part', place, text)
  }
  for (const { text, place, otherCase } of report.missingPictures) {
    // LaTeX found it where this reader does not look
    if (isComplete && !compile.saidMissing(text)) continue
    add('pictures', otherCase ? 'picture-case' : 'picture', place, text, {
      file: otherCase ?? '',
    })
  }

  // ---------------------------------------------------- title and abstract
  if (!report.hasTitlePage) states.title = 'off'
  else {
    const { title, knownTitlePage, titlePagePlace } = report
    if (title ? !title.text : knownTitlePage) {
      add('title', 'no-title', title?.place ?? titlePagePlace)
    }
    if (!report.author && knownTitlePage) {
      add('title', 'no-author', title?.place ?? titlePagePlace)
    }
  }
  const { abstract } = report
  if (!abstract) {
    if (report.expectsAbstract || limits.abstract) {
      add('abstract', 'no-abstract', null)
    } else states.abstract = 'off'
  } else if (abstract.words === 0) {
    add('abstract', 'empty-abstract', abstract.place)
  } else if (limits.abstract && abstract.words > limits.abstract) {
    add('abstract', 'long-abstract', abstract.place, '', {
      words: abstract.words,
      limit: limits.abstract,
      over: abstract.words - limits.abstract,
    })
  }

  // -------------------------------------------------------- the rest of it
  for (const { text, place } of report.emptySections) {
    add('sections', 'empty-section', place, text)
  }
  const twice =
    isComplete && health
      ? health.labels.map(({ key }) => ({
          key,
          places:
            report.repeatedLabels.find(label => label.key === key)?.places ??
            [],
        }))
      : report.repeatedLabels
  for (const { key, places } of twice) {
    add('labels', 'label-twice', places[1] ?? places[0] ?? null, key, {
      file: places.length > 1 ? places[0].path : '',
      line: places.length > 1 ? places[0].line : '',
    })
  }
  if (!report.figureCount) states.figures = 'off'
  for (const { kind, gaps, place, text, id } of report.figures) {
    const reason =
      gaps.includes('caption') && gaps.includes('mention')
        ? 'no-caption-mention'
        : gaps.includes('caption')
          ? 'no-caption'
          : gaps.includes('mention')
            ? 'no-mention'
            : 'no-label'
    add('figures', reason, place, text, { kind }, id)
  }

  // ------------------------------------------------- what only the PDF shows
  if (pdf !== 'ready') states.wide = 'wait'
  for (const { points, place: inLog, list, words } of compile.wide) {
    const place = inLog && {
      path: report.fileWith(words, inLog.line, inLog.path),
      line: inLog.line,
    }
    add(
      'wide',
      list ? `wide-${list}` : 'wide',
      place,
      place
        ? report.lineAt(place).replace(/\s+/g, ' ').trim().slice(0, 110)
        : '',
      { mm: Math.max(1, Math.round(points * MILLIMETRES)) }
    )
  }
  if (report.kind === 'slides') {
    for (const { points, place } of compile.tall) {
      if (!place) continue
      add(
        'wide',
        'tall',
        place,
        report.lineAt(place).replace(/\s+/g, ' ').trim().slice(0, 110),
        { mm: Math.max(1, Math.round(points * MILLIMETRES)) }
      )
    }
  }
  if (!limits.pages) states.pages = 'off'
  else if (compile.pages == null) states.pages = 'wait'
  else if (compile.pages > limits.pages) {
    add('pages', 'too-many-pages', null, '', {
      pages: compile.pages,
      limit: limits.pages,
      over: compile.pages - limits.pages,
    })
  }

  for (const { check } of findings) states[check] = 'look'
  return { findings, states }
}

export type Summary = {
  open: Finding[]
  fine: Finding[]
  /** checks with nothing left to look at, of all that apply */
  done: number
  total: number
  waiting: boolean
}

export function summarise(result: Result, fine: ReadonlySet<string>): Summary {
  const isFine = (finding: Finding) => finding.canBeFine && fine.has(finding.id)
  const open = result.findings.filter(finding => !isFine(finding))
  const left = new Set(open.map(finding => finding.check))
  const applying = CHECKS.filter(check => result.states[check] !== 'off')
  const waiting = applying.filter(check => result.states[check] === 'wait')
  return {
    open,
    fine: result.findings.filter(isFine),
    done: applying.length - waiting.length - left.size,
    total: applying.length,
    waiting: waiting.length > 0,
  }
}
