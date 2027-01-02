import { Fragment, useMemo } from 'react'
import Math from '../../../../formula-library/frontend/js/components/math'
import { BoxKind, ColourBox } from '../kinds'
import { previewPieces } from '../preview-text'

export const rgb = ([r, g, b]: [number, number, number]) =>
  `rgb(${r} ${g} ${b})`

const BLOCK_COLOURS = {
  block: '#3333b2',
  alertblock: '#b30000',
  exampleblock: '#007a00',
}

/** LaTeX as running text; formulas are typeset */
function LatexText({ text }: { text: string }) {
  const pieces = useMemo(() => previewPieces(text), [text])
  return pieces.map((piece, i) => {
    if (piece.type === 'math') {
      return <Math key={i} tex={piece.tex} display={piece.isDisplay} />
    }
    if (piece.type === 'paragraph') {
      return <span key={i} className="box-maker-paragraph" />
    }
    if (piece.type === 'item') {
      return (
        <Fragment key={i}>
          <br />
          {'\u2003•\u2002'}
        </Fragment>
      )
    }
    if (piece.look === 'bold') return <strong key={i}>{piece.text}</strong>
    if (piece.look === 'italic') return <em key={i}>{piece.text}</em>
    return <Fragment key={i}>{piece.text}</Fragment>
  })
}

/** The box as it will look on the page, or on a slide */
export default function BoxPreview({
  kind,
  word,
  title,
  body,
  number,
  beamer,
  placeholder,
}: {
  kind: BoxKind
  word: string
  title: string
  body: string
  /** Such as "1.1", or an empty string */
  number: string
  beamer: boolean
  placeholder: string
}) {
  const heading = title.trim()
  const text = body.trim() ? (
    <LatexText text={body} />
  ) : (
    <span className="box-maker-placeholder">{placeholder}</span>
  )
  if (beamer) {
    const block =
      kind.family === 'colour'
        ? kind.block
        : kind.id === 'example'
          ? 'exampleblock'
          : 'block'
    return (
      <div className="box-maker-slide" data-testid="box-maker-preview">
        <div style={{ color: BLOCK_COLOURS[block] }}>
          {kind.family === 'colour' || !heading ? (
            heading ? (
              <LatexText text={heading} />
            ) : (
              word
            )
          ) : kind.id === 'proof' ? (
            <LatexText text={heading} />
          ) : (
            <>
              {word} (<LatexText text={heading} />)
            </>
          )}
        </div>
        <div
          className={
            kind.family === 'statement' && kind.style === 'plain'
              ? 'box-maker-italic'
              : undefined
          }
        >
          {text}
        </div>
      </div>
    )
  }
  if (kind.family === 'colour') {
    return (
      <ColourPreview kind={kind}>
        {heading ? <LatexText text={heading} /> : word}
        {text}
      </ColourPreview>
    )
  }
  if (kind.style === 'proof') {
    return (
      <div className="box-maker-statement" data-testid="box-maker-preview">
        <em>{heading ? <LatexText text={heading} /> : word}.</em> {text}
        <span className="box-maker-square" aria-hidden="true">
          □
        </span>
      </div>
    )
  }
  const Word = kind.style === 'remark' ? 'em' : 'strong'
  return (
    <div className="box-maker-statement" data-testid="box-maker-preview">
      <Word>
        {word}
        {number && ` ${number}`}
      </Word>
      {heading && (
        <>
          {' '}
          (<LatexText text={heading} />)
        </>
      )}
      <Word>.</Word>{' '}
      <span className={kind.style === 'plain' ? 'box-maker-italic' : undefined}>
        {text}
      </span>
    </div>
  )
}

function ColourPreview({
  kind,
  children: [title, text],
}: {
  kind: ColourBox
  children: [React.ReactNode, React.ReactNode]
}) {
  return (
    <div
      className="box-maker-colour"
      data-testid="box-maker-preview"
      style={{
        borderColor: rgb(kind.frameRgb),
        backgroundColor: rgb(kind.backRgb),
      }}
    >
      <div style={{ backgroundColor: rgb(kind.frameRgb) }}>{title}</div>
      <div>{text}</div>
    </div>
  )
}

/** The small picture on the shelf */
export function KindPicture({
  kind,
  beamer,
}: {
  kind: BoxKind
  beamer: boolean
}) {
  const lines = (from: number, x = 8, end = 104) =>
    [0, 1, 2].map(i => (
      <rect
        key={i}
        x={x}
        y={from + i * 8}
        width={i === 2 ? (end - x) * 0.6 : end - x}
        height="2.5"
        rx="1"
        className="box-maker-words"
      />
    ))
  if (kind.family === 'colour' || beamer) {
    const colour =
      kind.family === 'colour' && !beamer
        ? rgb(kind.frameRgb)
        : BLOCK_COLOURS[
            kind.family === 'colour'
              ? kind.block
              : kind.id === 'example'
                ? 'exampleblock'
                : 'block'
          ]
    const back =
      kind.family === 'colour' && !beamer ? rgb(kind.backRgb) : '#fff'
    return (
      <svg viewBox="0 0 112 56" aria-hidden="true">
        <rect width="112" height="56" className="box-maker-sheet" />
        {beamer ? (
          <text x="8" y="17" className="box-maker-slide-word" fill={colour}>
            {kind.word}
          </text>
        ) : (
          <>
            <rect
              x="5"
              y="5"
              width="102"
              height="46"
              rx="4"
              fill={back}
              stroke={colour}
              strokeWidth="1.5"
            />
            <path
              d="M5 19V9a4 4 0 0 1 4-4h94a4 4 0 0 1 4 4v10z"
              fill={colour}
            />
            <text x="10" y="15.5" className="box-maker-bar-word">
              {kind.word}
            </text>
          </>
        )}
        {lines(beamer ? 26 : 26, beamer ? 8 : 11, beamer ? 104 : 101)}
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 112 56" aria-hidden="true">
      <rect width="112" height="56" className="box-maker-sheet" />
      <text
        x="8"
        y="18"
        className="box-maker-book-word"
        data-style={kind.style}
      >
        {kind.word}
        {kind.style === 'proof' ? '.' : ' 1.'}
      </text>
      {lines(26)}
      {kind.style === 'proof' && (
        <rect
          x="97"
          y="41"
          width="6"
          height="6"
          className="box-maker-end-square"
        />
      )}
    </svg>
  )
}
