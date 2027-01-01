import {
  CSSProperties,
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import type { Macro } from '../../../../revision-cards/frontend/js/macros'
import {
  Formula,
  LatexLine,
} from '../../../../revision-cards/frontend/js/components/latex-content'
import { useKindName } from '../../../../revision-cards/frontend/js/components/kind-name'
import {
  CRIB_SIZES,
  CribOptions,
  CribSize,
  CribTopic,
  itemName,
  LINE,
  PAGE,
} from '../crib'

/** Pixels of the browser in one millimetre */
const MM = 96 / 25.4

export type PaperRef = {
  /** The largest letters with which everything fits, or null */
  largestSize: () => CribSize | null
}

/**
 * The sheet in its real size, drawn smaller. What does not fit goes on in
 * columns to the right, out of sight, so that the page can be measured.
 */
const CribPaper = forwardRef<
  PaperRef,
  {
    topics: CribTopic[]
    /** The commands of each document */
    macros: Macro[][]
    options: Omit<CribOptions, 'title'>
    title: string
    /** Called with 1 for a full page, and more when it does not fit */
    onFill: (fill: number) => void
  }
>(function CribPaper({ topics, macros, options, title, onFill }, ref) {
  const { t } = useTranslation()
  const kindName = useKindName()
  const frame = useRef<HTMLDivElement>(null)
  const columns = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLSpanElement>(null)
  const [scale, setScale] = useState(0.5)
  const width = options.landscape ? PAGE.long : PAGE.short
  const height = options.landscape ? PAGE.short : PAGE.long

  const measure = useCallback(() => {
    if (!columns.current || !end.current) return 0
    const page = columns.current.getBoundingClientRect()
    const last = end.current.getBoundingClientRect()
    if (!page.width || !page.height) return 0
    const gap = (PAGE.gap / (width - 2 * PAGE.margin)) * page.width
    const step = (page.width + gap) / options.columns
    const full = Math.max(0, Math.round((last.left - page.left) / step))
    const rest = Math.min(
      1,
      Math.max(0, (last.bottom - page.top) / page.height)
    )
    return (full + rest) / options.columns
  }, [options.columns, width])

  useImperativeHandle(
    ref,
    () => ({
      largestSize: () => {
        const sheet = columns.current
        if (!sheet) return null
        const before = sheet.style.fontSize
        const size = [...CRIB_SIZES].reverse().find(size => {
          sheet.style.fontSize = `${size}pt`
          // a little room, as the letters of the PDF are not the same
          return measure() <= 0.97
        })
        sheet.style.fontSize = before
        return size ?? null
      },
    }),
    [measure]
  )

  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const resize = () =>
      element.clientWidth > 0 && setScale(element.clientWidth / (width * MM))
    resize()
    if (!('ResizeObserver' in window)) return
    const observer = new ResizeObserver(resize)
    observer.observe(element)
    return () => observer.disconnect()
  }, [width])

  // The formulas come one after the other: measure when they have settled
  useEffect(() => {
    const sheet = columns.current
    if (!sheet) return
    let timer = 0
    const later = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => onFill(measure()), 150)
    }
    later()
    const observer = new MutationObserver(later)
    observer.observe(sheet, { childList: true, subtree: true })
    return () => {
      observer.disconnect()
      window.clearTimeout(timer)
    }
  }, [measure, onFill, options, topics])

  return (
    <div
      ref={frame}
      className="crib-paper"
      role="img"
      aria-label={t('study_notes_crib_preview')}
      style={{ height: height * MM * scale }}
    >
      <div
        className="crib-paper-page"
        aria-hidden="true"
        style={
          {
            width: `${width}mm`,
            height: `${height}mm`,
            padding: `${PAGE.margin}mm`,
            transform: `scale(${scale})`,
          } as CSSProperties
        }
      >
        <div
          ref={columns}
          className="crib-paper-columns"
          style={{
            columnCount: options.columns,
            columnGap: `${PAGE.gap}mm`,
            fontSize: `${options.fontSize}pt`,
            lineHeight: LINE,
          }}
        >
          <strong className="crib-paper-title">{title}</strong>
          {topics.map(({ key, heading, items }) => (
            <div key={key}>
              {options.headings && heading && (
                <div className="crib-paper-topic">
                  <LatexLine tex={heading} macros={macros[items[0].document]} />
                </div>
              )}
              {items.map(item => {
                const own = macros[item.document]
                const name = itemName(item, kindName)
                return (
                  <div key={item.id} className="crib-paper-item">
                    {name && (
                      <strong>
                        <LatexLine tex={name} macros={own} />.{' '}
                      </strong>
                    )}
                    {item.pieces.map((piece, index) =>
                      piece.type === 'text' ? (
                        <span key={index}>
                          <LatexLine tex={piece.tex} macros={own} />{' '}
                        </span>
                      ) : (
                        <div key={index} className="crib-paper-formula">
                          <Formula
                            tex={piece.tex}
                            display
                            oneLine
                            macros={own}
                          />
                        </div>
                      )
                    )}
                  </div>
                )
              })}
            </div>
          ))}
          <span ref={end} className="crib-paper-end" />
        </div>
      </div>
    </div>
  )
})

export default CribPaper
