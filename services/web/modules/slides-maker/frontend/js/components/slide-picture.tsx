import { memo, ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImageSquare, PencilRuler } from '@phosphor-icons/react'
import type { Macro } from '../../../../revision-cards/frontend/js/macros'
import {
  Formula,
  LatexLine,
} from '../../../../revision-cards/frontend/js/components/latex-content'
import type { Shape, Theme } from '../write-slides'
import type { Slide } from '../deck'
import type { Details, Figure, Table } from '../report'

export type SlideLook = {
  theme: Theme
  shape: Shape
  macros: Macro[]
  details: Details
  /** The titles that the outline lists */
  sections: string[]
  /** The papers that the last slides name */
  references: string[]
  /** The address of a picture of the project, or null */
  pictureOf: (file: string) => string | null
}

const MAX_ROWS = 12

function FigurePicture({ figure, look }: { figure: Figure; look: SlideLook }) {
  const { t } = useTranslation()
  return (
    <>
      <div
        className="slide-pictures"
        data-many={
          figure.pictures.length > 1 ? figure.pictures.length : undefined
        }
      >
        {figure.drawing && (
          <span className="slide-placeholder">
            <PencilRuler aria-hidden />
            {t('slides_maker_drawing')}
          </span>
        )}
        {figure.pictures.map((picture, index) => {
          const url = picture.file && look.pictureOf(picture.file)
          return (
            <span className="slide-part" key={index}>
              {url ? (
                <img src={url} alt="" loading="lazy" draggable={false} />
              ) : (
                <span className="slide-placeholder">
                  <ImageSquare aria-hidden />
                  {picture.path.split('/').at(-1)}
                </span>
              )}
              {picture.caption && figure.pictures.length > 1 && (
                <small>
                  <LatexLine tex={picture.caption} macros={look.macros} />
                </small>
              )}
            </span>
          )
        })}
      </div>
      <Caption
        tex={figure.caption}
        macros={look.macros}
        word={t('slides_maker_figure')}
      />
    </>
  )
}

function Caption({
  tex,
  macros,
  word,
}: {
  tex: string
  macros: Macro[]
  word: string
}) {
  if (!tex) return null
  return (
    <p className="slide-caption">
      <span>{word}: </span>
      <LatexLine tex={tex} macros={macros} />
    </p>
  )
}

function TablePicture({ table, look }: { table: Table; look: SlideLook }) {
  const { t } = useTranslation()
  return (
    <>
      <Caption
        tex={table.caption}
        macros={look.macros}
        word={t('slides_maker_table')}
      />
      <table data-wide={table.width > 62 || table.rows.length > 7 || undefined}>
        <tbody>
          {table.rows.slice(0, MAX_ROWS).map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td
                  key={c}
                  colSpan={
                    c === row.length - 1
                      ? table.columns - row.length + 1
                      : undefined
                  }
                >
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </>
  )
}

function SlideBody({ slide, look }: { slide: Slide; look: SlideLook }) {
  const line = (tex: string) => <LatexLine tex={tex} macros={look.macros} />
  switch (slide.kind) {
    case 'outline':
      return (
        <ol className="slide-outline">
          {look.sections.map((title, index) => (
            <li key={index}>{line(title)}</li>
          ))}
        </ol>
      )
    case 'points':
    case 'list': {
      const Tag = slide.kind === 'list' && slide.numbered ? 'ol' : 'ul'
      return (
        <>
          {slide.kind === 'list' && slide.lead && <p>{line(slide.lead.tex)}</p>}
          <Tag>
            {slide.lines.map(
              ({ tex, on }, index) => on && <li key={index}>{line(tex)}</li>
            )}
          </Tag>
        </>
      )
    }
    case 'figure':
      return <FigurePicture figure={slide.figure} look={look} />
    case 'table':
      return <TablePicture table={slide.table} look={look} />
    case 'equation': {
      const { env, args, tex, lead, after } = slide.equation
      const name = `${env.replace(/\*$/, '')}*`
      return (
        <>
          {lead && <p>{line(lead.tex)}</p>}
          <Formula
            display
            oneLine
            macros={look.macros}
            tex={`\\begin{${name}}${args}${tex}\\end{${name}}`}
          />
          {after && <p>{line(after.tex)}</p>}
        </>
      )
    }
    case 'statement':
      return (
        <div className="slide-block">
          <strong>{line(slide.statement.title)}</strong>
          <p>{line(slide.statement.tex)}</p>
        </div>
      )
    case 'references':
      return (
        <ul className="slide-references">
          {look.references.map((text, index) => (
            <li key={index}>{text}</li>
          ))}
        </ul>
      )
    default:
      return null
  }
}

/** Draws nothing before it is near the part of the page that shows */
function useSeen() {
  const ref = useRef<HTMLDivElement>(null)
  const [seen, setSeen] = useState(
    () => typeof IntersectionObserver === 'undefined'
  )
  useEffect(() => {
    if (seen || !ref.current) return
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(entry => entry.isIntersecting)) setSeen(true)
      },
      { rootMargin: '300px' }
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [seen])
  return [ref, seen] as const
}

/** A small drawing of a slide, close to what the PDF shows */
function SlidePicture({
  slide,
  look,
  children,
}: {
  slide: Slide
  look: SlideLook
  children?: ReactNode
}) {
  const [ref, seen] = useSeen()
  const { details, macros, shape, theme } = look
  const plain = slide.kind === 'title' || slide.kind === 'end'
  return (
    <div
      ref={ref}
      className="slide-picture"
      data-theme-name={theme}
      data-shape={shape}
      data-kind={slide.kind}
    >
      {seen && (
        <div className="slide-paper">
          {!plain && (
            <div className="slide-title">
              <LatexLine tex={slide.title} macros={macros} />
            </div>
          )}
          {slide.kind === 'title' ? (
            <div className="slide-front">
              <div className="slide-front-title">
                <LatexLine tex={slide.title} macros={macros} />
              </div>
              {details.author && (
                <p>
                  {details.author
                    .split(/\\\\|\\and(?![a-zA-Z])/)
                    .map((name, index) => (
                      <span key={index}>
                        <LatexLine tex={name} macros={macros} />
                      </span>
                    ))}
                </p>
              )}
              {details.institute && (
                <small>
                  <LatexLine tex={details.institute} macros={macros} />
                </small>
              )}
              {details.date && (
                <p>
                  <LatexLine tex={details.date} macros={macros} />
                </p>
              )}
            </div>
          ) : slide.kind === 'end' ? (
            <div className="slide-front slide-end">
              <LatexLine tex={slide.title} macros={macros} />
            </div>
          ) : (
            <div className="slide-body">
              <SlideBody slide={slide} look={look} />
            </div>
          )}
        </div>
      )}
      {children}
    </div>
  )
}

export default memo(SlidePicture)
