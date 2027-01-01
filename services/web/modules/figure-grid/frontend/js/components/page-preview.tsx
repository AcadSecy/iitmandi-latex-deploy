import { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import type { PageSize } from '../../../../table-fit/frontend/js/page-size'
import { Grid, gridRows, lineOf, plainCaption } from '../grid-code'
import PictureView, { Shown } from './picture-view'

/** Lengths in points, drawn in the scale of the page */
const pt = (points: number) => `calc(var(--figure-grid-pt) * ${points})`

function TextLines({ count, heading }: { count: number; heading?: boolean }) {
  return (
    <div className="figure-grid-lines" aria-hidden="true">
      {Array.from({ length: count }, (_, index) => (
        <span
          key={index}
          data-heading={heading && index === 0}
          data-last={index === count - 1}
        />
      ))}
    </div>
  )
}

/** The figure on its page, in the right scale */
export default function PagePreview({
  grid,
  shown,
  page,
  size,
}: {
  grid: Grid
  shown: Shown[]
  page: PageSize
  /** How much of its place a picture takes, in percent */
  size: number
}) {
  const { t } = useTranslation()
  const line = lineOf(grid, page)
  const rows = gridRows(grid)
  const twoColumns = page.twoColumns && !grid.across
  const figure = (
    <div className="figure-grid-figure">
      {rows.map(({ widths, full, start }, row) => (
        <div
          key={row}
          className="figure-grid-row"
          style={{
            gridTemplateColumns: widths
              .map(width => pt(width * line))
              .join(' '),
            justifyContent:
              full && widths.length > 1 ? 'space-between' : 'center',
            columnGap: full ? 0 : pt(line * 0.03),
          }}
        >
          {widths.map((_, i) => {
            const index = start + i
            const picture = grid.pictures[index]
            return (
              <div
                key={index}
                className="figure-grid-part"
                data-testid="figure-grid-part"
              >
                <div
                  className="figure-grid-picture"
                  style={{
                    width: `${size}%`,
                    aspectRatio: String(picture.ratio),
                  }}
                >
                  <PictureView {...shown[index]} />
                </div>
                <div className="figure-grid-caption">
                  ({'abcdef'[index]}) {plainCaption(picture.caption)}
                </div>
              </div>
            )
          })}
        </div>
      ))}
      <div className="figure-grid-caption">
        {t('figure_grid_figure')} 1: {plainCaption(grid.caption)}
      </div>
    </div>
  )
  return (
    <div
      className="figure-grid-page"
      data-slide={page.beamer}
      role="img"
      aria-label={t('figure_grid_preview')}
      style={
        {
          '--figure-grid-paper': page.paperWidth,
          ...(page.beamer
            ? { aspectRatio: `${page.paperWidth} / ${page.paperHeight}` }
            : {}),
        } as CSSProperties
      }
    >
      <div
        className="figure-grid-inner"
        style={{
          padding: `${pt(page.beamer ? 14 : 26)} 0 ${pt(20)} ${pt(page.left)}`,
          fontSize: pt(page.fontSize),
          lineHeight: pt(page.lineHeight),
        }}
      >
        {twoColumns ? (
          <div
            className="figure-grid-two"
            style={{ gap: pt(page.textWidth - 2 * page.columnWidth) }}
          >
            <div style={{ width: pt(page.columnWidth) }}>
              <TextLines count={2} />
              {figure}
              <TextLines count={3} />
            </div>
            <div style={{ width: pt(page.columnWidth) }}>
              <TextLines count={16} />
            </div>
          </div>
        ) : (
          <div style={{ width: pt(page.textWidth) }}>
            <TextLines count={page.beamer ? 1 : 2} heading={page.beamer} />
            {figure}
            {!page.beamer && <TextLines count={3} />}
          </div>
        )}
      </div>
    </div>
  )
}
