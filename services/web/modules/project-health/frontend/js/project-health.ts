// Reads the last compile's log for problems with citations, references and
// labels. Everything here comes from what TeX, BibTeX or Biber wrote in their
// logs: a location is given only when the log names it, and what the log does
// not cover is listed as a limit instead of being reported as fine.
import LatexParser from '@/ide/log-parser/latex-log-parser'
import { normalizeFilePath } from '@/features/pdf-preview/util/output-files'

// TeX quotes keys `like this'; recent LaTeX and biblatex use 'this'
const OPEN = "[`'‘]"
const CLOSE = "['’]"
const CITATION_UNDEFINED = new RegExp(
  `(?:^|Warning: )Citation ${OPEN}(.+?)${CLOSE} (?:on page \\S+ )?undefined`
)
const REFERENCE_UNDEFINED = new RegExp(
  `(?:^|Warning: )Reference ${OPEN}(.+?)${CLOSE} (?:on page \\S+ )?undefined`
)
const LABEL_MULTIPLY_DEFINED = new RegExp(
  `(?:^|Warning: )Label ${OPEN}(.+?)${CLOSE} multiply defined`
)
// natbib, for a \bibitem key given twice in the bibliography
const CITATION_MULTIPLY_DEFINED = new RegExp(
  `(?:^|Warning: )Citation ${OPEN}(.+?)${CLOSE} multiply defined`
)
const INPUT_LINE = /on input line (\d+)/
// biblatex, while reading the bibliography Biber wrote
const BIBLATEX_NOT_FOUND =
  /The following entry could not be found in the database: (\S+)/
// The summaries at the end of the log, which name nothing
const UNDEFINED_SUMMARY = /There were undefined (?:references|citations)/
const MULTIPLY_DEFINED_SUMMARY =
  /There were multiply[- ]defined (?:labels|citations)/
// The last pass asked for another one, so references may not have settled
const RERUN_REQUESTED =
  /Label\(s\) may have changed\. Rerun to get cross-references right|Rerun to get citations correct|Please \(re\)run (?:Biber|BibTeX)|Please rerun LaTeX/

// BibTeX: Warning--I didn't find a database entry for "key"
// Biber:  I didn't find a database entry for 'key' (section 0)
const BIB_NOT_FOUND = /^I didn't find a database entry for ["'](.+?)["']/
// BibTeX: Repeated entry---line 9 of file refs.bib, then ` : @article{key`
const BIBTEX_REPEATED = /^Repeated entry\n\s*:\s*@\w+\s*[{(]\s*([^,\s]+)/
// Biber: Duplicate entry key: 'key' in file 'refs.bib', skipping ...
const BIBER_DUPLICATE = /^Duplicate entry key:? '(.+?)' in file '(.+?)'/

// output-files.ts reads at most this much of the log
export const MAX_LOG_SIZE = 1024 * 1024

export type Occurrence = {
  // the file as the log names it, relative to the main document's folder
  file: string | null
  line: number | null
  // the project file it is, or null when it is not one (or not named)
  projectPath: string | null
}

export type CitationProblem = {
  key: string
  occurrences: Occurrence[]
  // BibTeX, Biber or biblatex looked for the key and did not find it
  notInDatabase: boolean
}

export type ReferenceProblem = {
  key: string
  occurrences: Occurrence[]
}

// The log names the label, never where it is defined
export type LabelProblem = {
  key: string
}

export type BibKeyProblem = {
  key: string
  // each later definition BibTeX or Biber skipped; the first is not named
  repeats: Occurrence[]
  // natbib found the key twice among the bibliography items
  inBibliography: boolean
}

export type HealthLimit =
  | { type: 'log-unreadable' }
  | { type: 'log-truncated' }
  | { type: 'stopped-on-first-error' }
  | { type: 'compile-stopped' }
  | { type: 'compile-failed' }
  | { type: 'no-new-log'; error: string }
  | { type: 'rerun-requested' }
  | { type: 'not-typeset'; files: string[]; chapter: string | null }
  | { type: 'unnamed-undefined' }
  | { type: 'unnamed-multiply-defined' }

export type ProjectHealth = {
  citations: CitationProblem[]
  references: ReferenceProblem[]
  labels: LabelProblem[]
  bibKeys: BibKeyProblem[]
  limits: HealthLimit[]
}

export type BibLogEntryLike = {
  message?: string
  file?: string
  line?: number | string | null
}

export type HealthInput = {
  rawLog: string | null
  // the compile's BibTeX or Biber entries (type 'BibTeX:' in logEntries)
  bibEntries?: BibLogEntryLike[]
  // the compile's error, if any (see local-compile-context.tsx)
  error?: string
  stoppedOnFirstError?: boolean
  // the chapter compiled alone with "Compile one chapter"
  includeOnly?: string
  // maps a path from the log to a project file, or null when it is not one
  resolveFile?: (path: string) => string | null
}

// Compiles that ran and wrote a log, but did not reach the end of the document
const STOPPED_ERRORS = new Set(['timedout', 'terminated'])
const FAILED_ERRORS = new Set(['failure', 'exited'])

function logPath(path: string) {
  return normalizeFilePath(path).replace(/^\.\//, '')
}

function toLine(value: number | string | null | undefined) {
  const line = typeof value === 'string' ? parseInt(value, 10) : value
  return typeof line === 'number' && Number.isFinite(line) && line > 0
    ? line
    : null
}

function occurrence(
  file: string | undefined,
  line: number | string | null | undefined,
  resolveFile: HealthInput['resolveFile']
): Occurrence {
  const path = file ? logPath(file) : null
  return {
    file: path,
    line: path ? toLine(line) : null,
    projectPath: path && resolveFile ? resolveFile(path) : null,
  }
}

function addOccurrence(list: Occurrence[], item: Occurrence) {
  if (
    !list.some(
      existing => existing.file === item.file && existing.line === item.line
    )
  ) {
    list.push(item)
  }
}

function flattenFiles(files: { path: string; files: any[] }[]): string[] {
  const paths: string[] = []
  const stack = [...files]
  while (stack.length) {
    const file = stack.shift()!
    paths.push(logPath(file.path))
    stack.unshift(...file.files)
  }
  return paths
}

// Parts \include'd but left out of this compile: LaTeX reads their .aux
// file (left by an earlier compile) without typesetting their .tex file
function notTypeset(
  files: string[],
  resolveFile: HealthInput['resolveFile']
): string[] {
  const opened = new Set(files)
  const result: string[] = []
  for (const path of files) {
    if (!path.endsWith('.aux') || /(^|\/)output\.aux$/.test(path)) continue
    const tex = path.replace(/\.aux$/, '.tex')
    if (opened.has(tex) || result.includes(tex)) continue
    // only a project file proves it is an \include'd part
    const projectPath = resolveFile?.(tex)
    if (projectPath) result.push(projectPath)
  }
  return result
}

export function analyseCompileLog({
  rawLog,
  bibEntries = [],
  error,
  stoppedOnFirstError = false,
  includeOnly,
  resolveFile,
}: HealthInput): ProjectHealth {
  const citations = new Map<string, CitationProblem>()
  const references = new Map<string, ReferenceProblem>()
  const labels = new Map<string, LabelProblem>()
  const bibKeys = new Map<string, BibKeyProblem>()
  const limits: HealthLimit[] = []

  const citation = (key: string) => {
    let item = citations.get(key)
    if (!item) {
      item = { key, occurrences: [], notInDatabase: false }
      citations.set(key, item)
    }
    return item
  }
  const bibKey = (key: string) => {
    let item = bibKeys.get(key)
    if (!item) {
      item = { key, repeats: [], inBibliography: false }
      bibKeys.set(key, item)
    }
    return item
  }

  let undefinedSummary = false
  let multiplyDefinedSummary = false
  let rerunRequested = false
  let files: string[] = []

  try {
    // no log, or it could not be fetched: nothing can be said
    if (!rawLog) throw new Error('no compile log')
    // every warning, not only the first of a kind as the logs pane shows
    const parsed = new LatexParser(rawLog, { ignoreDuplicates: false }).parse()
    files = flattenFiles(parsed.files)

    for (const entry of parsed.all) {
      const message = entry.message
      let match: RegExpMatchArray | null

      if ((match = message.match(CITATION_UNDEFINED))) {
        const line = message.match(INPUT_LINE)?.[1]
        addOccurrence(
          citation(match[1]).occurrences,
          occurrence(entry.file, line, resolveFile)
        )
      } else if ((match = message.match(REFERENCE_UNDEFINED))) {
        const key = match[1]
        let item = references.get(key)
        if (!item) {
          item = { key, occurrences: [] }
          references.set(key, item)
        }
        const line = message.match(INPUT_LINE)?.[1]
        addOccurrence(
          item.occurrences,
          occurrence(entry.file, line, resolveFile)
        )
      } else if ((match = message.match(LABEL_MULTIPLY_DEFINED))) {
        // reported while reading an .aux file: that is not where it is defined
        labels.set(match[1], { key: match[1] })
      } else if ((match = message.match(CITATION_MULTIPLY_DEFINED))) {
        bibKey(match[1]).inBibliography = true
      } else if ((match = message.match(BIBLATEX_NOT_FOUND))) {
        citation(match[1]).notInDatabase = true
      } else if (UNDEFINED_SUMMARY.test(message)) {
        undefinedSummary = true
      } else if (MULTIPLY_DEFINED_SUMMARY.test(message)) {
        multiplyDefinedSummary = true
      } else if (RERUN_REQUESTED.test(message)) {
        rerunRequested = true
      }
    }
  } catch {
    limits.push({ type: 'log-unreadable' })
  }

  for (const entry of bibEntries) {
    const message = entry.message ?? ''
    let match: RegExpMatchArray | null
    if ((match = message.match(BIB_NOT_FOUND))) {
      citation(match[1]).notInDatabase = true
    } else if ((match = message.match(BIBTEX_REPEATED))) {
      addOccurrence(
        bibKey(match[1]).repeats,
        occurrence(entry.file, entry.line, resolveFile)
      )
    } else if ((match = message.match(BIBER_DUPLICATE))) {
      // Biber names the file but not the line
      addOccurrence(
        bibKey(match[1]).repeats,
        occurrence(match[2], null, resolveFile)
      )
    }
  }

  if (rawLog && rawLog.length > MAX_LOG_SIZE) {
    limits.push({ type: 'log-truncated' })
  }
  if (stoppedOnFirstError) {
    // the first pass stopped before BibTeX ran, so these may be transient
    citations.clear()
    references.clear()
    limits.push({ type: 'stopped-on-first-error' })
  } else if (error && STOPPED_ERRORS.has(error)) {
    limits.push({ type: 'compile-stopped' })
  } else if (error && FAILED_ERRORS.has(error)) {
    limits.push({ type: 'compile-failed' })
  } else if (error) {
    limits.push({ type: 'no-new-log', error })
  }
  if (rerunRequested) {
    limits.push({ type: 'rerun-requested' })
  }
  const skipped = notTypeset(files, resolveFile)
  if (skipped.length > 0 || includeOnly) {
    limits.push({
      type: 'not-typeset',
      files: skipped,
      chapter: includeOnly || null,
    })
  }
  if (undefinedSummary && citations.size === 0 && references.size === 0) {
    if (!stoppedOnFirstError) limits.push({ type: 'unnamed-undefined' })
  }
  if (multiplyDefinedSummary && labels.size === 0 && bibKeys.size === 0) {
    limits.push({ type: 'unnamed-multiply-defined' })
  }

  return {
    citations: [...citations.values()],
    references: [...references.values()],
    labels: [...labels.values()],
    bibKeys: [...bibKeys.values()],
    limits,
  }
}

export function problemCount(health: ProjectHealth) {
  return (
    health.citations.length +
    health.references.length +
    health.labels.length +
    health.bibKeys.length
  )
}
