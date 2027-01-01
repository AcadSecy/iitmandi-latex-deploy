import { ReactNode, useEffect, useRef } from 'react'
import { ImageSquare } from '@phosphor-icons/react'
import {
  Formula,
  LatexLine,
} from '../../../../revision-cards/frontend/js/components/latex-content'
import { typedLine } from '../../../../question-paper/frontend/js/typed-text'
import type { Deck } from '../deck'
import { Fields, LayoutId, pointsOf, shownRows, termsOf } from '../layouts'

const NO_MACROS: [] = []

function Line({ text }: { text: string }) {
  const tex = typedLine(text, false).tex.replace(
    /\\texthindi\{([^{}]*)\}/g,
    '$1'
  )
  return <LatexLine tex={tex} macros={NO_MACROS} />
}

function Points({ text, isNumbered }: { text: string; isNumbered?: boolean }) {
  const Tag = isNumbered ? 'ol' : 'ul'
  const groups: { text: string; below: string[] }[] = []
  for (const { text: words, level } of pointsOf(text)) {
    if (level === 0) groups.push({ text: words, below: [] })
    else groups.at(-1)!.below.push(words)
  }
  return (
    <Tag>
      {groups.map(({ text, below }, index) => (
        <li key={index}>
          <Line text={text} />
          {below.length > 0 && (
            <ul>
              {below.map((words, at) => (
                <li key={at}>
                  <Line text={words} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </Tag>
  )
}

function Picture({
  url,
  name,
  caption,
}: {
  url: string | null
  name: string
  caption: string
}) {
  return (
    <figure>
      {url ? (
        <img src={url} alt="" draggable={false} />
      ) : (
        <span className="slide-helper-no-picture">
          <ImageSquare aria-hidden />
          {name}
        </span>
      )}
      {caption.trim() && (
        <figcaption>
          <Line text={caption} />
        </figcaption>
      )}
    </figure>
  )
}

function Body({
  layout,
  fields,
  picture,
}: {
  layout: LayoutId
  fields: Fields
  picture: ReactNode
}) {
  switch (layout) {
    case 'points':
      return <Points text={fields.points} />
    case 'steps':
      return <Points text={fields.points} isNumbered />
    case 'columns':
      return (
        <div className="slide-helper-columns" data-top>
          {(['left', 'right'] as const).map(side => (
            <div key={side}>
              {fields[`${side}Heading`].trim() && (
                <h4>
                  <Line text={fields[`${side}Heading`]} />
                </h4>
              )}
              <Points text={fields[side]} />
            </div>
          ))}
        </div>
      )
    case 'picture-left':
    case 'picture-right':
      return (
        <div
          className="slide-helper-columns"
          data-reverse={layout === 'picture-right' || undefined}
        >
          {picture}
          <div>
            <Points text={fields.points} />
          </div>
        </div>
      )
    case 'picture':
      return picture
    case 'statement':
      return (
        <div className="slide-helper-middle">
          <strong data-size="large">
            <Line text={fields.statement} />
          </strong>
          {fields.note.trim() && (
            <p>
              <Line text={fields.note} />
            </p>
          )}
        </div>
      )
    case 'table': {
      const rows = shownRows(fields.rows)
      return (
        <table>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {row.map((cell, c) => (
                  <td key={c}>{cell.trim() && <Line text={cell} />}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      )
    }
    case 'quote':
      return (
        <div className="slide-helper-middle">
          <em>
            “<Line text={fields.quote.trim().replace(/^"([^]*)"$/, '$1')} />”
          </em>
          <p>
            — <Line text={fields.who} />
          </p>
        </div>
      )
    case 'equation': {
      const tex = fields.equation
        .trim()
        .replace(/^(?:\$\$?|\\\[)|(?:\$\$?|\\\])$/g, '')
      return (
        <>
          <Formula tex={tex} display oneLine />
          <ul className="slide-helper-terms">
            {termsOf(fields.terms).map(({ sign, meaning }, index) => (
              <li key={index}>
                {sign ? <Formula tex={sign} /> : <span>▸</span>}
                <span>
                  <Line text={meaning} />
                </span>
              </li>
            ))}
          </ul>
        </>
      )
    }
    case 'code':
      return <pre>{fields.code.replace(/\t/g, '    ')}</pre>
    case 'section':
    case 'thanks':
      return (
        <div className="slide-helper-middle">
          <strong data-size="huge">
            <Line
              text={layout === 'section' ? fields.section : fields.closing}
            />
          </strong>
          {layout === 'section'
            ? fields.note.trim() && (
                <p>
                  <Line text={fields.note} />
                </p>
              )
            : [fields.name, fields.email, fields.link].map(
                (text, index) =>
                  text.trim() && (
                    <p key={index}>
                      {index === 0 ? <Line text={text} /> : <code>{text}</code>}
                    </p>
                  )
              )}
        </div>
      )
    default:
      return null
  }
}

/** The slide about as the PDF shows it */
export default function SlideView({
  layout,
  fields,
  deck,
  pictureUrl,
  pictureName,
  onFit,
}: {
  layout: LayoutId
  /** With examples for the empty ones */
  fields: Fields
  deck: Deck
  pictureUrl: string | null
  pictureName: string
  onFit: (fits: boolean) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const isPlain =
    ['statement', 'section', 'thanks'].includes(layout) || !fields.title.trim()

  useEffect(() => {
    const box = ref.current
    const content = box?.firstElementChild
    if (!box || !content || typeof ResizeObserver === 'undefined') return
    const measure = () =>
      onFit(
        content.scrollHeight <= box.clientHeight + 2 &&
          content.scrollWidth <= box.clientWidth + 2
      )
    const observer = new ResizeObserver(measure)
    observer.observe(box)
    observer.observe(content)
    return () => observer.disconnect()
  }, [layout, onFit])

  return (
    <div
      className="slide-helper-slide"
      data-look={deck.theme}
      data-layout={layout}
      style={{ aspectRatio: String(deck.ratio) }}
    >
      <div
        className="slide-helper-paper"
        style={
          {
            '--pt': `calc(100cqw / ${deck.ratio > 1.45 ? 455 : 364})`,
          } as React.CSSProperties
        }
      >
        {!isPlain && (
          <div className="slide-helper-slide-title">
            <Line text={fields.title} />
          </div>
        )}
        <div className="slide-helper-slide-body" ref={ref}>
          <div>
            <Body
              layout={layout}
              fields={fields}
              picture={
                <Picture
                  url={pictureUrl}
                  name={pictureName}
                  caption={fields.caption}
                />
              }
            />
          </div>
        </div>
      </div>
    </div>
  )
}
