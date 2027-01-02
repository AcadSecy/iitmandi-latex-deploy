import { useTranslation } from 'react-i18next'
import type { PrintSetup } from '../print-setup'

// A4 pages, drawn 0.72 units to the millimetre
const SCALE = 0.72
const WIDTH = 210 * SCALE
const HEIGHT = 297 * SCALE
const GAP = 3
const TOP = 6
const LEFT = { x: 4 }
const RIGHT = { x: 4 + WIDTH + GAP }

type Content = 'text' | 'chapter' | 'end' | 'empty' | 'back'

/** The open document: what a reader sees on the left and on the right */
export default function OpenPages({
  setup,
  hasChapters,
}: {
  setup: PrintSetup
  hasChapters: boolean
}) {
  const { t } = useTranslation()
  const { twoSides, chaptersRight } = setup
  const binding = setup.binding ?? 0
  const left: Content = !twoSides
    ? 'back'
    : !hasChapters
      ? 'text'
      : chaptersRight
        ? 'empty'
        : 'chapter'
  const right: Content =
    hasChapters && (chaptersRight || !twoSides) ? 'chapter' : 'text'
  const notes: Record<Content, string> = {
    text: t('print_setup_page_text'),
    chapter: t('print_setup_page_chapter'),
    end: t('print_setup_page_text'),
    empty: t('print_setup_page_empty'),
    back: t('print_setup_page_back'),
  }
  const total = 2 * WIDTH + GAP + 8
  return (
    <figure className="print-setup-pages">
      <svg
        viewBox={`0 0 ${total} ${HEIGHT + 2 * TOP}`}
        role="img"
        aria-label={t('print_setup_picture', {
          left: notes[left],
          right: notes[right],
          binding,
        })}
      >
        <defs>
          <pattern
            id="print-setup-strip"
            width="5"
            height="5"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <rect width="5" height="5" className="print-setup-strip-back" />
            <line x1="0" y1="0" x2="0" y2="5" className="print-setup-strip" />
          </pattern>
        </defs>
        <Page setup={setup} content={left} side="left" />
        <Page setup={setup} content={right} side="right" />
        <line
          className="print-setup-spine"
          x1={RIGHT.x - GAP / 2}
          x2={RIGHT.x - GAP / 2}
          y1={TOP - 4}
          y2={TOP + HEIGHT + 4}
        />
      </svg>
      <figcaption aria-hidden>
        <span>{notes[left]}</span>
        <span>{notes[right]}</span>
      </figcaption>
    </figure>
  )
}

function Page({
  setup,
  content,
  side,
}: {
  setup: PrintSetup
  content: Content
  side: 'left' | 'right'
}) {
  const { proof } = setup
  const binding = (setup.binding ?? 0) * SCALE
  const isLeft = side === 'left'
  const x = isLeft ? LEFT.x : RIGHT.x
  // the margin next to the spine, and the one at the outer edge
  const inner = (proof?.margin ? 20 : 25) * SCALE + binding
  const outer = (proof?.margin ? 60 : 25) * SCALE
  const from = x + (isLeft ? outer : inner)
  const width = WIDTH - inner - outer
  const step = proof?.spacing ? 11 : 6
  const isBlank = content === 'empty' || content === 'back'
  const start = TOP + 25 * SCALE + (content === 'chapter' ? 34 : 0)
  const bottom = TOP + HEIGHT - 27 * SCALE
  const picture = { top: start + 5 * step, height: 42 }
  const lines: { y: number; width: number }[] = []
  for (let y = start, n = 1; y < bottom; y += step, n++) {
    if (y > picture.top - step && y < picture.top + picture.height + step) {
      continue
    }
    lines.push({ y, width: n % 6 === 4 ? width * 0.6 : width })
  }
  return (
    <g className={`print-setup-page print-setup-page-${content}`}>
      <rect
        className="print-setup-paper"
        x={x}
        y={TOP}
        width={WIDTH}
        height={HEIGHT}
      />
      {binding > 0 && (
        <rect
          fill="url(#print-setup-strip)"
          x={isLeft ? x + WIDTH - binding : x}
          y={TOP}
          width={binding}
          height={HEIGHT}
        />
      )}
      {!isBlank && (
        <>
          {content === 'chapter' && (
            <>
              <rect
                className="print-setup-heading"
                x={from}
                y={TOP + 25 * SCALE}
                width={width * 0.35}
                height={5}
              />
              <rect
                className="print-setup-heading"
                x={from}
                y={TOP + 25 * SCALE + 10}
                width={width * 0.75}
                height={8}
              />
            </>
          )}
          {lines.map(line => (
            <g key={line.y}>
              <rect
                className="print-setup-words"
                x={from}
                y={line.y}
                width={line.width}
                height={2.4}
              />
              {proof?.numbers && (
                <rect
                  className="print-setup-number"
                  x={from - 8}
                  y={line.y}
                  width={3.5}
                  height={2.4}
                />
              )}
            </g>
          ))}
          <Drawing
            look={proof?.pictures ?? 'colour'}
            x={from + width * 0.18}
            y={picture.top}
            width={width * 0.64}
            height={picture.height}
          />
          {proof?.margin && (
            <path
              className="print-setup-pen"
              transform={`translate(${isLeft ? x + 7 : from + width + 7} ${start + 8})`}
              d="M0 6c4-7 7-7 6 0s5 4 8-2 6-2 5 3 6 1 9-2M1 16c6-5 8 1 13-2s7-3 12 0M0 26c5-3 9-3 14-1"
            />
          )}
        </>
      )}
      <rect
        className="print-setup-words"
        x={x + (isLeft ? outer + width / 2 : inner + width / 2) - 3}
        y={TOP + HEIGHT - 17 * SCALE}
        width={content === 'back' ? 0 : 6}
        height={2.4}
      />
    </g>
  )
}

function Drawing({
  look,
  x,
  y,
  width,
  height,
}: {
  look: 'colour' | 'grey' | 'frames'
  x: number
  y: number
  width: number
  height: number
}) {
  const bars = [0.45, 0.8, 0.6, 0.95]
  return (
    <g className={`print-setup-drawing print-setup-drawing-${look}`}>
      <rect x={x} y={y} width={width} height={height} />
      {look !== 'frames' &&
        bars.map((part, index) => (
          <rect
            key={part}
            className={`print-setup-bar print-setup-bar-${index}`}
            x={x + width * (0.1 + index * 0.21)}
            y={y + height * (0.92 - part * 0.8)}
            width={width * 0.15}
            height={height * part * 0.8}
          />
        ))}
    </g>
  )
}
