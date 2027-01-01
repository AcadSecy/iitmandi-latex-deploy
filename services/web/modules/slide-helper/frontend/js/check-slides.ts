// Looks through the slides for what makes them hard to read
import type { Place } from '../../../project-map/frontend/js/read-document'
import { plainText } from '../../../project-map/frontend/js/latex-scan'
import type { DocumentText } from '../../../submit-check/frontend/js/document-text'
import { Frame, framesIn } from './deck'

export type FindingKind =
  | 'overflow'
  | 'words'
  | 'items'
  | 'code'
  | 'tiny'
  | 'picture'
  | 'title'

export type Finding = {
  kind: FindingKind
  place: Place
  /** Words, points, or about how many lines do not fit */
  count: number
}

export type SlideReport = {
  number: number
  title: string
  place: Place
  words: number
  findings: Finding[]
}

/** More than somebody can read while they listen */
export const MOST_WORDS = 60
export const MOST_ITEMS = 8
export const MOST_CODE_LINES = 16
/** One line of a slide in points */
const LINE = 13.6

const NO_WORDS =
  /\\begin\s*\{(tabular\*?|tabularx|tikzpicture|axis|equation\*?|align\*?|gather\*?|multline\*?|thebibliography)\}[^]*?\\end\s*\{\1\}|\\(?:note|includegraphics|label|cite[a-zA-Z]*|ref|eqref|vspace|hspace|vskip|input|url|setbeamer[a-z]*|usebeamer[a-z]*|animate[a-z]*|movie|column|begin|end)\*?\s*(?:<[^>]*>)?\s*(?:\[[^\]]*\]\s*)*(?:\{(?:[^{}]|\{(?:[^{}]|\{[^{}]*\})*\})*\})+|\$\$[^$]*\$\$|\$[^$]*\$|\\\[[^]*?\\\]|\\\([^]*?\\\)/g

/** The words that a slide shows, without formulas, tables and drawings */
export function wordsOn(body: string) {
  const text = body
    .replace(NO_WORDS, ' ')
    .replace(/\\[a-zA-Z]+\*?(?:\s*<[^>]*>)?/g, ' ')
  return text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’-]*/gu)?.length ?? 0
}

const isTitled = ({ options, title }: Frame, body: string) =>
  title.trim() !== '' ||
  /(?:^|,)\s*(?:plain|standout|c,plain)\b/.test(options) ||
  /\\(?:titlepage|maketitle|sectionpage|subsectionpage|partpage|insertsection(?:head)?|tableofcontents|printbibliography|bibliography)(?![a-zA-Z])/.test(
    body
  )

const SIZED = /\b(?:width|height|scale|totalheight|size)\s*=/

/**
 * `tall` are the places of the log where a page is too high: LaTeX names the
 * line of \end{frame}.
 */
export function checkSlides(
  document: Pick<DocumentText, 'plain' | 'bodyStart' | 'placeAt'>,
  tall: { points: number; place: Place | null }[] = []
): SlideReport[] {
  const { plain, bodyStart, placeAt } = document
  const head = plain.slice(0, bodyStart)
  const hasUsualSize = /\\setkeys\s*\{Gin\}\s*\{[^{}]*(?:width|height)/.test(
    head
  )
  return framesIn(plain)
    .filter(({ from }) => from >= bodyStart)
    .map((frame, index) => {
      const body = plain.slice(frame.bodyFrom, frame.bodyTo)
      const place = placeAt(frame.from)
      const end = placeAt(Math.max(frame.from, frame.to - 1))
      const findings: Finding[] = []
      const breaks = /allowframebreaks/.test(frame.options)
      const words = wordsOn(body)

      const over = tall.filter(
        item =>
          item.place?.path === end.path &&
          item.place.line <= end.line &&
          (place.path !== end.path || item.place.line >= place.line)
      )
      if (over.length > 0) {
        const points = Math.max(...over.map(({ points }) => points))
        findings.push({
          kind: 'overflow',
          place,
          count: Math.max(1, Math.round(points / LINE)),
        })
      }
      if (words > MOST_WORDS && !breaks) {
        findings.push({ kind: 'words', place, count: words })
      }
      const items = body.match(/\\item(?![a-zA-Z])/g)?.length ?? 0
      if (items > MOST_ITEMS && !breaks) {
        findings.push({ kind: 'items', place, count: items })
      }
      // code is blanked out, but its lines are still there
      const code = [
        ...body.matchAll(
          /\\begin\s*\{(lstlisting|verbatim|semiverbatim|minted|Verbatim)\}([^]*?)\\end\s*\{\1\}/g
        ),
      ].reduce((sum, match) => sum + (match[2].split('\n').length - 2), 0)
      if (code > MOST_CODE_LINES && !breaks) {
        findings.push({ kind: 'code', place, count: code })
      }
      const tiny = /\\(?:tiny|scriptsize)(?![a-zA-Z])/.exec(body)
      if (tiny) {
        findings.push({
          kind: 'tiny',
          place: placeAt(frame.bodyFrom + tiny.index),
          count: 1,
        })
      }
      if (!hasUsualSize) {
        for (const match of body.matchAll(
          /\\includegraphics\s*(?:<[^>]*>)?\s*(?:\[([^\]]*)\])?\s*\{/g
        )) {
          if (SIZED.test(match[1] ?? '')) continue
          findings.push({
            kind: 'picture',
            place: placeAt(frame.bodyFrom + match.index),
            count: 1,
          })
        }
      }
      const hasPicture = /\\includegraphics|\\begin\s*\{tikzpicture\}/.test(
        body
      )
      if (!isTitled(frame, body) && !(hasPicture && words < 6)) {
        findings.push({ kind: 'title', place, count: 1 })
      }
      return {
        number: index + 1,
        title: plainText(frame.title, 80),
        place,
        words,
        findings,
      }
    })
}
