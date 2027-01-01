import { useDeferredValue, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import type { Report, Source } from '../checks'
import { PlaceButton } from './check-tab'

export type Filter = '' | 'cited' | 'never'

const STEP = 40

/** Every source with the sentences that cite it */
export default function SourcesTab({
  report,
  search,
  filter,
  onSearch,
  onFilter,
  onOpen,
}: {
  report: Report
  search: string
  filter: Filter
  onSearch: (search: string) => void
  onFilter: (filter: Filter) => void
  onOpen: (place: Place) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [most, setMost] = useState(STEP)
  const wanted = useDeferredValue(search)
  const sources = useMemo(() => {
    const words = wanted.toLowerCase().split(/\s+/).filter(Boolean)
    return report.sources.filter(({ key, about, title, cites }) => {
      if (filter === 'cited' && cites.length === 0) return false
      if (filter === 'never' && cites.length > 0) return false
      const text = `${key} ${about} ${title}`.toLowerCase()
      return words.every(word => text.includes(word))
    })
  }, [filter, report, wanted])
  return (
    <>
      <div className="reference-check-tools">
        <label className="visually-hidden" htmlFor={`${id}-search`}>
          {t('reference_check_search')}
        </label>
        <OLFormControl
          id={`${id}-search`}
          type="search"
          value={search}
          placeholder={t('reference_check_search')}
          onChange={event => {
            onSearch(event.target.value)
            setMost(STEP)
          }}
        />
        <OLFormSelect
          aria-label={t('reference_check_filter')}
          value={filter}
          onChange={event => onFilter(event.target.value as Filter)}
        >
          <option value="">{t('reference_check_all')}</option>
          <option value="cited">{t('reference_check_cited')}</option>
          <option value="never">{t('reference_check_never')}</option>
        </OLFormSelect>
      </div>
      <p className="reference-check-note" role="status">
        {t('reference_check_sources', { count: sources.length })}
      </p>
      <ul className="reference-check-sources">
        {sources.slice(0, most).map(source => (
          <SourceRow key={source.id} source={source} onOpen={onOpen} />
        ))}
      </ul>
      {sources.length > most && (
        <OLButton variant="secondary" onClick={() => setMost(most + 200)}>
          {t('reference_check_more')}
        </OLButton>
      )}
    </>
  )
}

function SourceRow({
  source,
  onOpen,
}: {
  source: Source
  onOpen: (place: Place) => void
}) {
  const { t } = useTranslation()
  const { key, about, title, place, cites, isOutside } = source
  return (
    <li>
      <p className="title">{title || key}</p>
      <p>
        {about && <span className="about">{about}</span>}
        <code>{key}</code>
        <PlaceButton place={place} onOpen={onOpen} />
      </p>
      {cites.length === 0 ? (
        <p className="reference-check-quiet">
          {isOutside
            ? t('reference_check_outside', { file: place.path })
            : t('reference_check_never')}
        </p>
      ) : (
        <details>
          <summary>
            {t('reference_check_cited_times', { count: cites.length })}
          </summary>
          <ol>
            {cites.map(({ sentence, place }, i) => (
              <li key={i}>
                <button
                  type="button"
                  className="reference-check-sentence"
                  title={t('reference_check_open', {
                    place: place.path,
                    line: place.line,
                  })}
                  onClick={() => onOpen(place)}
                >
                  <span>
                    {sentence.map((piece, n) =>
                      n % 2 ? <mark key={n}>{piece}</mark> : piece
                    )}
                  </span>
                  <small>
                    {place.path}:{place.line}
                  </small>
                </button>
              </li>
            ))}
          </ol>
        </details>
      )}
    </li>
  )
}
