import {
  forwardRef,
  memo,
  ReactNode,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowsOutLineVertical } from '@phosphor-icons/react'
import { changedWords, Comparison, Piece, Row } from '../compare'
import type { Unit } from '../units'

/** Equal lines that stay around a change */
const CONTEXT = 3
/** Fewer equal lines than this are not worth a fold */
const LEAST_FOLD = 4
const BLOCK = 60
const ROW_HEIGHT = 24
const NONE: Set<number> = new Set()

type Item =
  | { type: 'row'; row: Row; isSame: boolean; change: number | null }
  | { type: 'fold'; part: number; from: number; to: number }

export type DiffViewHandle = { show: (change: number) => void }

type Props = {
  a: Unit[]
  b: Unit[]
  comparison: Comparison
  ignoreSpaces: boolean
  /** The change that the buttons have gone to */
  current: number | null
  /** Opens a line in the editor; null for a text that is not in the project */
  openA: ((line: number) => void) | null
  openB: ((line: number) => void) | null
}

function itemsOf({ parts }: Comparison, unfolded: Set<number>): Item[] {
  const items: Item[] = []
  let change = 0
  parts.forEach(({ isSame, rows }, part) => {
    const row = (row: Row, index: number): Item => ({
      type: 'row',
      row,
      isSame,
      change: !isSame && index === 0 ? change : null,
    })
    if (!isSame) {
      rows.forEach((one, index) => items.push(row(one, index)))
      change++
      return
    }
    const from = part === 0 ? 0 : CONTEXT
    const to = rows.length - (part === parts.length - 1 ? 0 : CONTEXT)
    if (to - from < LEAST_FOLD || unfolded.has(part)) {
      for (const one of rows) items.push(row(one, -1))
      return
    }
    for (const one of rows.slice(0, from)) items.push(row(one, -1))
    items.push({ type: 'fold', part, from, to })
    for (const one of rows.slice(to)) items.push(row(one, -1))
  })
  return items
}

/** Both texts beside each other, drawn piece by piece as they are scrolled to */
const DiffView = forwardRef<DiffViewHandle, Props>(function DiffView(
  { a, b, comparison, ignoreSpaces, current, openA, openB },
  ref
) {
  const { t } = useTranslation()
  // what was unfolded belongs to one comparison, and is gone with the next
  const [opened, setOpened] = useState({ comparison, parts: NONE })
  const unfolded = opened.comparison === comparison ? opened.parts : NONE
  const root = useRef<HTMLDivElement>(null)
  const items = useMemo(
    () => itemsOf(comparison, unfolded),
    [comparison, unfolded]
  )
  const blocks = useMemo(() => {
    const blocks: Item[][] = []
    for (let i = 0; i < items.length; i += BLOCK) {
      blocks.push(items.slice(i, i + BLOCK))
    }
    return blocks
  }, [items])

  const [target, setTarget] = useState<{ change: number } | null>(null)
  useImperativeHandle(
    ref,
    () => ({ show: change => setTarget({ change }) }),
    []
  )
  const targetBlock = useMemo(
    () =>
      target
        ? blocks.findIndex(block =>
            block.some(
              item => item.type === 'row' && item.change === target.change
            )
          )
        : -1,
    [blocks, target]
  )
  useLayoutEffect(() => {
    if (!target) return
    // by hand, because scrollIntoView moves the whole dialog as well
    const scroll = () => {
      const view = root.current
      const row = view?.querySelector(`[data-change="${target.change}"]`)
      if (!view || !row) return
      const from = view.getBoundingClientRect()
      view.scrollTop +=
        row.getBoundingClientRect().top - from.top - from.height / 3
    }
    scroll()
    // the pieces around it get their height when they are drawn
    const timers = [60, 200].map(ms => window.setTimeout(scroll, ms))
    return () => timers.forEach(timer => window.clearTimeout(timer))
  }, [target])

  return (
    <div
      ref={root}
      className="compare-files-view"
      tabIndex={0}
      role="region"
      aria-label={t('compare_files_differences')}
      data-testid="compare-files-view"
    >
      {blocks.map((block, index) => (
        <LazyBlock
          key={index}
          count={block.length}
          root={root}
          isForced={index === targetBlock}
        >
          {() =>
            block.map((item, i) =>
              item.type === 'fold' ? (
                <button
                  key={`fold-${item.part}`}
                  type="button"
                  className="compare-files-fold"
                  onClick={() =>
                    setOpened({
                      comparison,
                      parts: new Set(unfolded).add(item.part),
                    })
                  }
                >
                  <ArrowsOutLineVertical size={16} aria-hidden />
                  {t('compare_files_equal_lines', {
                    count: item.to - item.from,
                  })}
                </button>
              ) : (
                <RowView
                  key={i}
                  a={item.row.a === null ? null : a[item.row.a]}
                  b={item.row.b === null ? null : b[item.row.b]}
                  isSame={item.isSame}
                  change={item.change}
                  isCurrent={item.change !== null && item.change === current}
                  ignoreSpaces={ignoreSpaces}
                  openA={openA}
                  openB={openB}
                />
              )
            )
          }
        </LazyBlock>
      ))}
    </div>
  )
})
export default DiffView

function LazyBlock({
  count,
  root,
  isForced,
  children,
}: {
  count: number
  root: React.RefObject<HTMLDivElement>
  isForced: boolean
  children: () => ReactNode
}) {
  const element = useRef<HTMLDivElement>(null)
  const [wasNear, setNear] = useState(
    typeof IntersectionObserver !== 'function'
  )
  const isShown = wasNear || isForced
  useEffect(() => {
    if (isForced) setNear(true)
  }, [isForced])
  useEffect(() => {
    if (wasNear || !element.current) return
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) setNear(true)
      },
      { root: root.current, rootMargin: '800px' }
    )
    observer.observe(element.current)
    return () => observer.disconnect()
  }, [root, wasNear])
  return (
    <div
      ref={element}
      style={isShown ? undefined : { height: count * ROW_HEIGHT }}
    >
      {isShown && children()}
    </div>
  )
}

const RowView = memo(function RowView({
  a,
  b,
  isSame,
  change,
  isCurrent,
  ignoreSpaces,
  openA,
  openB,
}: {
  a: Unit | null
  b: Unit | null
  isSame: boolean
  change: number | null
  isCurrent: boolean
  ignoreSpaces: boolean
  openA: ((line: number) => void) | null
  openB: ((line: number) => void) | null
}) {
  const words = useMemo(
    () =>
      a && b && !isSame ? changedWords(a.text, b.text, ignoreSpaces) : null,
    [a, b, ignoreSpaces, isSame]
  )
  return (
    <div
      className="compare-files-row"
      data-same={isSame || undefined}
      data-change={change ?? undefined}
      data-current={isCurrent || undefined}
    >
      <Side unit={a} sign={isSame ? '' : '−'} pieces={words?.a} open={openA} />
      <Side unit={b} sign={isSame ? '' : '+'} pieces={words?.b} open={openB} />
    </div>
  )
})

function Side({
  unit,
  sign,
  pieces,
  open,
}: {
  unit: Unit | null
  sign: '' | '−' | '+'
  pieces?: Piece[]
  open: ((line: number) => void) | null
}) {
  const { t } = useTranslation()
  const side = sign === '−' ? 'old' : sign === '+' ? 'new' : undefined
  if (!unit) return <div className="compare-files-side" data-empty />
  const { line, text } = unit
  return (
    <div className="compare-files-side" data-side={side}>
      {open ? (
        <button
          type="button"
          className="compare-files-number"
          // the keyboard goes to the changed lines, not to every line
          tabIndex={sign ? 0 : -1}
          title={t('compare_files_open_line', { line })}
          aria-label={t('compare_files_open_line', { line })}
          onClick={() => open(line)}
        >
          {line}
        </button>
      ) : (
        <span className="compare-files-number">{line}</span>
      )}
      <span className="compare-files-sign">
        <span aria-hidden>{sign}</span>
        {sign && (
          <span className="visually-hidden">
            {sign === '+' ? t('compare_files_new') : t('compare_files_old')}
          </span>
        )}
      </span>
      <code>
        {pieces
          ? pieces.map(({ text, isChanged }, i) =>
              isChanged ? <mark key={i}>{text}</mark> : text
            )
          : text}
      </code>
    </div>
  )
}
