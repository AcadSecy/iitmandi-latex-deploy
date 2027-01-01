// What the last compile says: the state of the PDF, its pages, and the lines
// that are too wide. References and labels come from the Project check.
import LatexParser from '@/ide/log-parser/latex-log-parser'
import {
  analyseCompileLog,
  compileWroteLog,
  projectPathCandidates,
  type BibLogEntryLike,
  type ProjectHealth,
} from '../../../project-health/frontend/js/project-health'
import type { Place } from '../../../project-map/frontend/js/read-document'

export type PdfState =
  /** never made, or the last compile made none */
  | 'none'
  | 'failed'
  /** being made, or its log is still being read */
  | 'making'
  /** the text has changed since */
  | 'old'
  /** only the pages before the compile was stopped */
  | 'partial'
  /** one chapter, or without pictures, as chosen beside Recompile */
  | 'chapter'
  | 'draft'
  | 'ready'

export type WideLine = {
  /** how far it sticks out, in points */
  points: number
  place: Place | null
  /** lists that LaTeX writes itself */
  list: 'references' | 'contents' | null
  /** words of the line, as far as the log shows them */
  words: string[]
}

export type CompileFacts = {
  pdf: PdfState
  health: ProjectHealth | null
  /** whether the log tells of the whole document as it is now */
  isComplete: boolean
  pages: number | null
  wide: WideLine[]
  tall: WideLine[]
  errors: { count: number; message: string; place: Place | null } | null
  /** whether LaTeX said that it did not find this file */
  saidMissing: (name: string) => boolean
}

type LogEntryLike = BibLogEntryLike & { type?: string }

export type CompileInput = {
  compiling: boolean
  hasPdf: boolean
  isPartial: boolean
  uncompiled: boolean
  error?: string
  stoppedOnFirstError: boolean
  includeOnly?: string
  draft?: boolean
  rawLog?: string | null
  logEntries?: { all: LogEntryLike[]; errors: LogEntryLike[] }
  /** the main file that was compiled */
  rootPath: string
  exists: (path: string) => boolean
}

/** 10 pt, about 3.5 mm: less is hardly seen */
export const WIDE = 10

// memoize could not keep the drawings for the next time. They are in the PDF.
const ONLY_SLOWER = /^Package memoize Error: Extraction of externs/

const LISTS: Record<string, WideLine['list']> = {
  bbl: 'references',
  toc: 'contents',
  lof: 'contents',
  lot: 'contents',
}

const BOX = /^Overfull \\([hv])box \(([\d.]+)pt too (?:wide|high)\)/
const BOX_WITH_TEXT =
  /^Overfull \\[hv]box \([\d.]+pt too (?:wide|high)\)[^\n]*\n([^\n]*)/gm

function readBoxes(
  rawLog: string,
  toPlace: (file?: string, line?: number | string | null) => Place | null
) {
  const wide: WideLine[] = []
  const tall: WideLine[] = []
  const { typesetting } = new LatexParser(rawLog, {
    ignoreDuplicates: false,
  }).parse()
  const boxes = typesetting.filter(({ message }) => BOX.test(message))
  const inLog = Array.from(rawLog.matchAll(BOX_WITH_TEXT))
  for (const [index, { message, file, line }] of boxes.entries()) {
    const match = BOX.exec(message)!
    const points = Number(match[2])
    if (!(points > WIDE)) continue
    const place = toPlace(file, line)
    const list = LISTS[file?.split('.').at(-1) ?? ''] ?? null
    if (!place && !list) continue
    const into = match[1] === 'h' ? wide : tall
    const known = into.find(item =>
      place
        ? item.place?.path === place.path && item.place.line === place.line
        : item.list === list && !item.place
    )
    if (known) known.points = Math.max(known.points, points)
    else {
      into.push({
        points,
        place,
        list: place ? null : list,
        words:
          inLog.length === boxes.length
            ? (inLog[index][1]
                .replace(/\\[^\s]*/g, ' ')
                .match(/[a-zA-Z]{5,}/g)
                ?.slice(0, 8) ?? [])
            : [],
      })
    }
  }
  return { wide, tall }
}

export function readCompile(input: CompileInput): CompileFacts {
  const { rawLog, logEntries, rootPath, exists } = input
  const rootFolder = rootPath.includes('/')
    ? rootPath.slice(0, rootPath.lastIndexOf('/'))
    : ''
  const resolveFile = (path: string) =>
    projectPathCandidates(rootFolder, path).find(exists) ?? null
  const toPlace = (file?: string, line?: number | string | null) => {
    const path = file ? resolveFile(file) : null
    const number = Number(line)
    return path && number > 0 ? { path, line: number } : null
  }

  const pdf: PdfState = input.compiling
    ? 'making'
    : !input.hasPdf
      ? input.error || input.stoppedOnFirstError
        ? 'failed'
        : 'none'
      : !logEntries
        ? 'making'
        : input.uncompiled
          ? 'old'
          : input.isPartial
            ? 'partial'
            : input.error || input.stoppedOnFirstError
              ? // the PDF on show is still the one of an earlier compile
                compileWroteLog(input.error)
                ? 'failed'
                : 'old'
              : input.includeOnly
                ? 'chapter'
                : input.draft
                  ? 'draft'
                  : 'ready'

  const nothing: CompileFacts = {
    pdf,
    health: null,
    isComplete: false,
    pages: null,
    wide: [],
    tall: [],
    errors: null,
    saidMissing: () => false,
  }
  // While a new PDF is made, the log is the one of the PDF before
  if (!logEntries || !rawLog || input.compiling) return nothing

  const health = analyseCompileLog({
    rawLog,
    bibEntries: logEntries.all.filter(entry => entry.type === 'BibTeX:'),
    error: input.error,
    stoppedOnFirstError: input.stoppedOnFirstError,
    includeOnly: input.includeOnly,
    resolveFile,
  })
  const hasWholeLog = health.limits.every(
    limit => limit.type === 'rerun-requested'
  )
  const pages = input.includeOnly
    ? undefined
    : Array.from(
        rawLog.matchAll(/Output written on [^\n]*?\((\d+) pages?[,)]/g)
      ).at(-1)?.[1]
  const { wide, tall } =
    pdf === 'ready' ? readBoxes(rawLog, toPlace) : { wide: [], tall: [] }
  const errors = logEntries.errors.filter(
    ({ message }) => !ONLY_SLOWER.test(message ?? '')
  )
  const first = errors[0]
  return {
    pdf,
    health,
    isComplete: pdf === 'ready' && hasWholeLog,
    pages: pages && input.hasPdf && pdf !== 'failed' ? Number(pages) : null,
    wide,
    tall,
    errors: first
      ? {
          count: errors.length,
          message: first.message ?? '',
          place: toPlace(first.file, first.line),
        }
      : null,
    saidMissing: name => {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
      return new RegExp(
        `File \`${escaped}(?:\\.(?:pdf|PDF|png|PNG|jpg|JPG|jpeg|JPEG|mps|jbig2|JBIG2|jb2|JB2|eps|EPS|ps|svg|SVG|bmp|BMP))?'`
      ).test(rawLog)
    },
  }
}
