import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { draw, withoutLabels } from '../draw'
import { placeTokens, readMath } from '../math-tokens'
import type { Place } from '../find-formulas'

export type Shown = {
  open: string
  /** All between them */
  inner: string
  close: string
  place: Place
}

const nameOf = ({ open }: Shown) => /^\\begin\{([^{}]*)\}/.exec(open)?.[1] ?? ''

/** What MathJax draws: one formula, or the lines of a multline by themselves */
function sourcesOf(shown: Shown) {
  const { open, inner, close } = shown
  const name = nameOf(shown)
  if (name.startsWith('multline')) {
    return splitAtRows(withoutLabels(inner)).map(row => `{}${row}`)
  }
  return [withoutLabels(name ? open + inner + close : inner)]
}

/** The text between the \\ that are not inside something else */
function splitAtRows(text: string) {
  try {
    const rows = ['']
    for (const { type, depth, text: code } of placeTokens(readMath(text))) {
      if (type === 'row' && depth === 0) rows.push('')
      else rows[rows.length - 1] += code
    }
    return rows
  } catch {
    return [text]
  }
}

const TAG = /\\tag\*?\s*\{([^{}]*)\}/
const UNNUMBERED = /\\(?:nonumber|notag)(?![a-zA-Z])/

/** What stands at the right of each row: a number, a tag, or nothing */
function numbersOf(shown: Shown) {
  const name = nameOf(shown)
  const hasRows = /^(?:align|eqnarray)\*?$/.test(name)
  const rows = hasRows ? splitAtRows(shown.inner) : [shown.inner]
  let number = 0
  const numbers = rows.map(row => {
    const tag = TAG.exec(row)
    if (tag) return `(${tag[1]})`
    return /^(?:align|eqnarray|equation|multline)$/.test(name) &&
      !UNNUMBERED.test(row)
      ? `(${++number})`
      : ''
  })
  return numbers.some(Boolean) ? numbers : []
}

/**
 * A formula on a piece of the page, as wide there as it is in the PDF: one that
 * is too wide goes over the edge of the line here too.
 */
export default function FormulaPaper({
  shown,
  definitions,
  line,
  size,
  small = false,
}: {
  shown: Shown
  definitions: string
  /** How wide the line is, and how big the letters are, in points */
  line: number
  size: number
  small?: boolean
}) {
  const { t } = useTranslation()
  const ref = useRef<HTMLSpanElement>(null)
  const [width, setWidth] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const isInline = shown.place === 'inline'
  const sources = JSON.stringify(sourcesOf(shown))

  useEffect(() => {
    let isCurrent = true
    Promise.all(
      (JSON.parse(sources) as string[]).map(source =>
        // in the line it is lower, and MathJax would cut it in pieces there
        draw(isInline ? `\\textstyle ${source}` : source, definitions)
      )
    ).then(
      rows => {
        if (!isCurrent) return
        const isDrawn = rows.every(({ svg }) => svg !== null)
        setFailed(!isDrawn)
        if (!isDrawn) return
        const widest = Math.max(...rows.map(({ width }) => width))
        ref.current?.replaceChildren(
          ...rows.map(({ svg, width }) => {
            const copy = svg!.cloneNode(true) as SVGElement
            copy.removeAttribute('height')
            copy.removeAttribute('style')
            // the lines of a multline reach over the whole line of the page
            const all = rows.length > 1 ? line / size : width
            copy.setAttribute('width', `${(width / (all || 1)) * 100}%`)
            copy.setAttribute('aria-hidden', 'true')
            return copy
          })
        )
        setWidth(
          rows.length > 1 ? Math.max(line, widest * size) : widest * size
        )
      },
      () => {
        if (isCurrent) setFailed(true)
      }
    )
    return () => {
      isCurrent = false
    }
  }, [definitions, isInline, line, size, sources])

  const isWide = width !== null && width > line + 1
  const numbers = numbersOf(shown)
  const isTight =
    numbers.length > 0 && width !== null && width > line - 4 * size && !isWide
  return (
    <span
      className="equation-tools-paper"
      data-small={small}
      data-wide={isWide && !isInline}
      data-place={shown.place}
      data-tight={isTight}
      style={{ maxWidth: `${(line / size) * 1.95}rem` }}
    >
      <span className="equation-tools-line">
        {isInline && !failed && <span className="equation-tools-words" />}
        <span
          ref={ref}
          className="equation-tools-formula"
          data-rows={JSON.parse(sources).length > 1}
          data-numbered={numbers.length > 0}
          role="img"
          aria-label={shown.inner.trim()}
          hidden={failed}
          style={{ width: `${((width ?? 0) / line) * 100}%` }}
        />
        {isInline && !failed && <span className="equation-tools-words" />}
        {failed && (
          <span className="equation-tools-failed">
            {small ? '' : t('equation_tools_not_drawn')}
          </span>
        )}
        {numbers.length > 0 && !failed && (
          <span className="equation-tools-numbers" aria-hidden="true">
            {numbers.map((number, index) => (
              <span key={index}>{number}</span>
            ))}
          </span>
        )}
      </span>
    </span>
  )
}
