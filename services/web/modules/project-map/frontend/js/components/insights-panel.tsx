import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import type { Insights } from '../map-insights'
import type { DocumentMap, MissingKey, Place } from '../read-document'
import ItemButton, { type Actions } from './item-button'

const SHORT_LIST = 6

function Finding({
  title,
  hint,
  rows,
  open,
  tone = 'look',
}: {
  title: string
  hint: string
  rows: ReactNode[]
  open?: boolean
  tone?: 'fix' | 'look' | 'note'
}) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  if (!rows.length) return null
  const shown = all ? rows : rows.slice(0, SHORT_LIST)
  return (
    <details className={`project-map-finding tone-${tone}`} open={open}>
      <summary>
        <span>{title}</span>
        <span className="project-map-count">{rows.length}</span>
      </summary>
      <p className="project-map-hint">{hint}</p>
      <ul>
        {shown.map((row, i) => (
          <li key={i}>{row}</li>
        ))}
      </ul>
      {shown.length < rows.length && (
        <OLButton variant="link" size="sm" onClick={() => setAll(true)}>
          {t('project_map_show_more', { count: rows.length - shown.length })}
        </OLButton>
      )}
    </details>
  )
}

function PlaceButton({
  name,
  detail,
  place,
  openPlace,
}: {
  name: string
  detail?: string
  place: Place
  openPlace: (place: Place) => void
}) {
  const { t } = useTranslation()
  const where = t('project_map_place', {
    path: place.path,
    line: place.line,
    interpolation: { escapeValue: false },
  })
  return (
    <button
      type="button"
      className="project-map-item"
      title={t('project_map_open_in_editor')}
      onClick={() => openPlace(place)}
    >
      <span className="project-map-item-text">
        <span className="project-map-item-name">{name}</span>
        <span className="project-map-item-detail"> {detail || where}</span>
      </span>
    </button>
  )
}

export function countFindings(insights: Insights) {
  return (
    insights.missingReferences.length +
    insights.missingCitations.length +
    insights.unmentioned.length +
    insights.long.length +
    insights.short.length +
    insights.empty.length
  )
}

/** What may be worth a second look, before the person hands the work in */
export default function InsightsPanel({
  map,
  insights,
  actions,
  openPlace,
}: {
  map: DocumentMap
  insights: Insights
  actions: Actions
  openPlace: (place: Place) => void
}) {
  const { t } = useTranslation()
  const missing = (list: MissingKey[]) =>
    list.map(({ key, places }) => (
      <PlaceButton
        key={key}
        name={key}
        place={places[0]}
        openPlace={openPlace}
      />
    ))
  const length = (times: number) =>
    t('project_map_times', {
      times: times.toLocaleString(undefined, {
        maximumFractionDigits: 1,
      }),
    })
  const nothing =
    countFindings(insights) + insights.uncited.length === 0 &&
    map.nodes.length > 1

  return (
    <div className="project-map-insights">
      <h3>{t('project_map_findings')}</h3>
      {nothing && (
        <p className="project-map-fine">
          <CheckCircle aria-hidden weight="fill" />
          {t('project_map_all_fine')}
        </p>
      )}
      <Finding
        tone="fix"
        open
        title={t('project_map_missing_references')}
        hint={t('project_map_missing_references_hint')}
        rows={missing(insights.missingReferences)}
      />
      <Finding
        tone="fix"
        open
        title={t('project_map_missing_citations')}
        hint={t('project_map_missing_citations_hint')}
        rows={missing(insights.missingCitations)}
      />
      <Finding
        open
        title={t('project_map_unmentioned')}
        hint={t('project_map_unmentioned_hint')}
        rows={insights.unmentioned.map(node => (
          <ItemButton key={node.id} node={node} actions={actions} />
        ))}
      />
      <Finding
        open
        title={t('project_map_long')}
        hint={t('project_map_long_hint')}
        rows={insights.long.map(({ node, times }) => (
          <ItemButton
            key={node.id}
            node={node}
            actions={actions}
            note={length(times)}
          />
        ))}
      />
      <Finding
        open
        title={t('project_map_short')}
        hint={t('project_map_short_hint')}
        rows={insights.short.map(({ node, times }) => (
          <ItemButton
            key={node.id}
            node={node}
            actions={actions}
            note={length(times)}
          />
        ))}
      />
      <Finding
        title={t('project_map_empty_sections')}
        hint={t('project_map_empty_sections_hint')}
        rows={insights.empty.map(node => (
          <ItemButton key={node.id} node={node} actions={actions} />
        ))}
      />
      <Finding
        tone="note"
        title={t('project_map_uncited')}
        hint={t('project_map_uncited_hint')}
        rows={insights.uncited.map(({ entry, place }) => (
          <PlaceButton
            key={entry.key}
            name={
              [entry.authors, entry.year].filter(Boolean).join(' ') || entry.key
            }
            detail={actions.names.shorten(entry.title, 90)}
            place={place}
            openPlace={openPlace}
          />
        ))}
      />
      <Finding
        tone="note"
        title={t('project_map_cited_once')}
        hint={t('project_map_cited_once_hint')}
        rows={insights.citedOnce.map(node => (
          <ItemButton key={node.id} node={node} actions={actions} />
        ))}
      />
      <Finding
        tone="note"
        title={t('project_map_unused_files')}
        hint={t('project_map_unused_files_hint')}
        rows={insights.unusedFiles.map(path => (
          <PlaceButton
            key={path}
            name={path.slice(path.lastIndexOf('/') + 1)}
            detail={path.includes('/') ? path : ' '}
            place={{ path, line: 1 }}
            openPlace={openPlace}
          />
        ))}
      />
    </div>
  )
}
