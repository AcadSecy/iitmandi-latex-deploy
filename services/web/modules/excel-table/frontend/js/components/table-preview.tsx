import { CSSProperties, Fragment, memo } from 'react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import { superscript } from '../../../../line-fit/frontend/js/lab-numbers'
import type { Cell } from '../sheet'
import type { Lines, Placed, Table, TextSize } from '../table'

const MOST_ROWS = 60
/** The size of 10 pt on the page, and one centimetre beside it */
const FONT = 14
const CM = (FONT / 10) * 28.45

function CellText({ cell }: { cell: Cell }) {
  const { text, kind, parts, bold } = cell
  if (kind === 'number') {
    const power = /^([-−]?[\d.,]+)E([+-])0*(\d+)$/.exec(text)
    if (power) {
      const exponent = Number(power[3]) * (power[2] === '-' ? -1 : 1)
      return <>{`${power[1].replace('-', '−')} × 10${superscript(exponent)}`}</>
    }
    return <>{text.replace(/^-/, '−')}</>
  }
  if (!parts) return <>{text}</>
  return parts.map((part, i) => {
    let shown = <>{part.text}</>
    if (part.shift === 'up') shown = <sup>{shown}</sup>
    if (part.shift === 'down') shown = <sub>{shown}</sub>
    if (part.italic) shown = <i>{shown}</i>
    if (part.bold && !bold) shown = <b>{shown}</b>
    return <Fragment key={i}>{shown}</Fragment>
  })
}

/** The table as it will be printed */
function TablePreview({
  table,
  lines,
  size,
  caption,
}: {
  table: Table
  lines: Lines
  size: TextSize
  caption: string
}) {
  const { t } = useTranslation()
  const { columns, rows, headRows } = table
  const shown = rows.slice(0, MOST_ROWS)
  const scale = { normal: 1, small: 0.9, footnotesize: 0.8 }[size]
  const style = (placed: Placed): CSSProperties => {
    const width =
      placed.columns === 1 ? columns[placed.column].width : placed.width
    return {
      textAlign: placed.align,
      ...(width
        ? { width: width * CM, minWidth: width * CM, whiteSpace: 'normal' }
        : {}),
    }
  }
  return (
    <div className="excel-table-preview" data-testid="excel-table-preview">
      {caption.trim() && (
        <p className="excel-table-caption">
          {t('excel_table_shown_caption', { caption: caption.trim() })}
        </p>
      )}
      <div className="excel-table-printed">
        <table
          className={`excel-table-${lines}`}
          style={{ fontSize: FONT * scale }}
        >
          <tbody>
            {shown.map((cells, row) => (
              <tr
                key={row}
                className={classNames({
                  'excel-table-last-head': row === headRows - 1,
                })}
              >
                {cells
                  .filter(({ isCovered }) => !isCovered)
                  .map(placed => {
                    const { cell, column } = placed
                    const Tag = row < headRows ? 'th' : 'td'
                    return (
                      <Tag
                        key={column}
                        colSpan={placed.columns}
                        rowSpan={Math.min(placed.rows, shown.length - row)}
                        className={classNames({
                          'excel-table-bold': cell?.bold,
                          'excel-table-italic': cell?.italic,
                          'excel-table-over':
                            row < headRows - 1 &&
                            cell &&
                            placed.columns > 1 &&
                            placed.rows === 1,
                        })}
                        style={style(placed)}
                      >
                        {cell && <CellText cell={cell} />}
                      </Tag>
                    )
                  })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > MOST_ROWS && (
        <p className="excel-table-more">
          {t('excel_table_more_rows', { count: rows.length - MOST_ROWS })}
        </p>
      )}
    </div>
  )
}

export default memo(TablePreview)
