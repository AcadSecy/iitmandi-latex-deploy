import type { CSSProperties } from 'react'
import Formula from '../../../../formula-library/frontend/js/components/math'
import type { Piece } from '../../../../box-maker/frontend/js/preview-text'
import { screenColour } from '../colours'
import { Choices, lookOf, Reading } from '../looks'
import { captionPieces, PreviewCell, previewOf, roughWidth } from '../preview'

function Text({ pieces }: { pieces: Piece[] }) {
  return pieces.map((piece, index) => {
    if (piece.type === 'math') return <Formula key={index} tex={piece.tex} />
    if (piece.type !== 'text') return <span key={index}> </span>
    if (piece.look === 'bold') return <b key={index}>{piece.text}</b>
    if (piece.look === 'italic') return <i key={index}>{piece.text}</i>
    return <span key={index}>{piece.text}</span>
  })
}

function CellContent({ cell }: { cell: PreviewCell }) {
  const { room, pieces } = cell
  if (!room) return <Text pieces={pieces} />
  return (
    <>
      <span className="table-looks-room">{room[0]}</span>
      <Text
        pieces={pieces.map(piece =>
          piece.type === 'text'
            ? { ...piece, text: piece.text.replace('-', '−') }
            : piece
        )}
      />
      <span className="table-looks-room">{room[1]}</span>
    </>
  )
}

/** The student's own table in a look, as it will be printed */
export default function LookPicture({
  reading,
  choices,
  rows,
  small = false,
}: {
  reading: Reading
  choices: Choices
  /** The most rows below the head */
  rows: number
  /** On the shelf: as small as its place, without the caption */
  small?: boolean
}) {
  const preview = previewOf(reading, choices, rows)
  const look = lookOf(choices.look)
  const style = {
    '--table-looks-head': screenColour(
      choices.colour,
      look.head === 'dark' ? 'dark' : 'head'
    ),
    '--table-looks-stripe': screenColour(choices.colour, 'stripe'),
    '--table-looks-air': `${(choices.air - 1) * 0.6 + 0.12}em`,
    ...(small && {
      fontSize: `${Math.max(0.42, Math.min(0.65, 13.4 / roughWidth(preview)))}rem`,
    }),
  } as CSSProperties
  const caption = small ? [] : captionPieces(reading)
  const note = caption.length > 0 && (
    <div className="table-looks-caption">
      <Text pieces={caption} />
    </div>
  )
  return (
    <div className="table-looks-picture" style={style}>
      {choices.caption === 'above' && note}
      <table
        data-rules={look.rules}
        data-head={look.head ?? 'none'}
        data-open={!preview.lastLine}
      >
        <tbody>
          {preview.rows.map((row, index) => (
            <tr
              key={index}
              data-place={
                row.isHead
                  ? index === choices.headRows - 1
                    ? 'head-end'
                    : 'head'
                  : 'body'
              }
              data-stripe={row.isStripe}
              data-line={row.line}
            >
              {row.cells.map(cell => (
                <td
                  key={cell.column}
                  colSpan={cell.span}
                  rowSpan={cell.rows}
                  data-align={
                    cell.align === 'S' && row.isHead ? 'c' : cell.align
                  }
                  data-bold={cell.bold}
                  data-group={row.isHead && cell.span > 1}
                >
                  <CellContent cell={cell} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {choices.caption === 'below' && note}
    </div>
  )
}
