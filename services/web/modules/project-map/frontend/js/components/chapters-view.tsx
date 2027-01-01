import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { chapterRows, type ChapterRow } from '../map-insights'
import type { DocumentMap } from '../read-document'
import type { Actions } from './item-button'

type Column = 'words' | 'figures' | 'tables' | 'equations' | 'citations'

/** The chapters side by side: how long they are and what is in them */
export default function ChaptersView({
  map,
  actions,
}: {
  map: DocumentMap
  actions: Actions
}) {
  const { t } = useTranslation()
  const { names, colourOf, select, selectedId } = actions
  const rows = useMemo(() => chapterRows(map), [map])
  const columns: { id: Column; title: string }[] = [
    { id: 'words', title: t('words') },
    { id: 'figures', title: names.plural.figure },
    { id: 'tables', title: names.plural.table },
    { id: 'equations', title: names.plural.equation },
    { id: 'citations', title: t('project_map_citations') },
  ]
  const most = (id: Column) => Math.max(1, ...rows.map(row => row[id]))
  const total = rows.reduce((sum, row) => sum + row.words, 0)
  const number = new Intl.NumberFormat()
  const percent = new Intl.NumberFormat(undefined, { style: 'percent' })

  const parts = (row: ChapterRow) => {
    const inSections = row.sections.reduce((sum, s) => sum + s.allWords, 0)
    return [
      { id: row.node.id, words: row.words - inSections, title: '' },
      ...row.sections.map(section => ({
        id: section.id,
        words: section.allWords,
        title: names.short(section),
      })),
    ].filter(part => part.words > 0)
  }

  return (
    <div className="project-map-chapters">
      <h3>{t('project_map_from_first_to_last')}</h3>
      <p className="project-map-hint">{t('project_map_strip_hint')}</p>
      {/* The table below says the same */}
      <div className="project-map-strip" aria-hidden="true">
        {rows
          .filter(row => row.words > 0)
          .map(row => (
            <button
              key={row.node.id}
              type="button"
              tabIndex={-1}
              className="project-map-strip-chapter"
              style={{ flexGrow: row.words, color: colourOf(row.node) }}
              title={`${names.short(row.node)}: ${number.format(row.words)}`}
              onClick={() => select(row.node.id)}
            >
              <span className="project-map-strip-parts">
                {parts(row).map((part, i) => (
                  <span
                    key={part.id}
                    title={
                      part.title &&
                      `${part.title}: ${number.format(part.words)}`
                    }
                    style={{
                      flexGrow: part.words,
                      opacity: i % 2 ? 0.72 : 1,
                    }}
                  />
                ))}
              </span>
              <span className="project-map-strip-name">
                {row.node.number || names.short(row.node)}
              </span>
            </button>
          ))}
      </div>

      <table className="project-map-table" role="table">
        <thead role="rowgroup">
          <tr role="row">
            <th scope="col" role="columnheader">
              {t('project_map_chapter')}
            </th>
            {columns.map(({ id, title }) => (
              <th key={id} scope="col" role="columnheader">
                {title}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map(row => (
            <tr
              key={row.node.id}
              role="row"
              className={selectedId === row.node.id ? 'is-selected' : undefined}
            >
              <th scope="row" role="rowheader">
                <button
                  type="button"
                  className="project-map-chapter-name"
                  aria-current={selectedId === row.node.id ? 'true' : undefined}
                  onClick={() => select(row.node.id)}
                >
                  <span
                    className="project-map-dot"
                    style={{ background: colourOf(row.node) }}
                  />
                  {names.short(row.node)}
                </button>
              </th>
              {columns.map(({ id, title }) => (
                <td key={id} role="cell" className={`column-${id}`}>
                  <span className="project-map-cell-name" aria-hidden="true">
                    {title}
                  </span>
                  <span className="project-map-bar" aria-hidden="true">
                    {row[id] > 0 && (
                      <span
                        style={{
                          width: `${(100 * row[id]) / most(id)}%`,
                          background: colourOf(row.node),
                        }}
                      />
                    )}
                  </span>
                  <span className="project-map-value">
                    {number.format(row[id])}
                    {id === 'words' && total > 0 && (
                      <small> {percent.format(row.words / total)}</small>
                    )}
                  </span>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
