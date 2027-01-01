import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import { PlaceButton } from '../../../../todo-list/frontend/js/components/reader-window'
import type { Abbreviation } from '../abbreviations'

function Places({
  places,
  onOpen,
}: {
  places: Place[]
  onOpen: (place: Place) => void
}) {
  return places.slice(0, 4).map((place, i) => (
    <Fragment key={`${place.path}:${place.line}:${i}`}>
      {i > 0 && ' '}
      <PlaceButton place={place} onOpen={onOpen} />
    </Fragment>
  ))
}

export default function AbbreviationRow({
  item,
  long,
  isIn,
  canChange,
  onLong,
  onIn,
  onExplain,
  onOpen,
}: {
  item: Abbreviation
  long: string
  /** whether it goes into the list */
  isIn: boolean
  /** whether the files may be changed now */
  canChange: boolean
  onLong: (long: string) => void
  onIn: (isIn: boolean) => void
  onExplain: () => void
  onOpen: (place: Place) => void
}) {
  const { t } = useTranslation()
  const { short, problem, also, count, first, explained, canExplain } = item
  const hasProblem = (kind: Abbreviation['problem']) =>
    problem === kind || also.includes(kind)
  return (
    <li className="abbr-row" data-out={!isIn || undefined}>
      <input
        type="checkbox"
        aria-label={t('abbr_in_list', { short })}
        title={t('abbr_in_list', { short })}
        checked={isIn}
        onChange={event => onIn(event.target.checked)}
      />
      <strong title={t('abbr_used', { count })}>{short}</strong>
      <div>
        <OLFormControl
          aria-label={t('abbr_meaning_of', { short })}
          placeholder={t('abbr_meaning')}
          value={long}
          maxLength={300}
          onChange={event => onLong(event.target.value)}
        />
        <p>
          {explained.length === 0 ? (
            <>
              {t('abbr_first_used')} <Places places={[first]} onOpen={onOpen} />
            </>
          ) : (
            <>
              {hasProblem('late') && (
                <>
                  {t('abbr_first_used')}{' '}
                  <Places places={[first]} onOpen={onOpen} />{' '}
                </>
              )}
              {t('abbr_explained')}{' '}
              <Places places={explained} onOpen={onOpen} />
            </>
          )}
          <span>{t('abbr_used', { count })}</span>
          {problem === 'missing' && canExplain && canChange && (
            <OLButton
              variant="secondary"
              size="sm"
              disabled={!long.trim()}
              onClick={onExplain}
            >
              {t('abbr_explain_there')}
            </OLButton>
          )}
        </p>
        {problem === 'missing' && count === 1 && <p>{t('abbr_only_once')}</p>}
        {also.length > 0 && (
          <p>
            {also.includes('twice') && t('abbr_also_twice')}{' '}
            {also.includes('unused') && t('abbr_also_unused')}{' '}
            {also.includes('abstract') && t('abbr_also_abstract')}
          </p>
        )}
      </div>
    </li>
  )
}
