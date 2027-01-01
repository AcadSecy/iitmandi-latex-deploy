import { useTranslation } from 'react-i18next'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import MathView from '../../../../formula-library/frontend/js/components/math'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import { PlaceButton } from '../../../../todo-list/frontend/js/components/reader-window'
import type { DocumentSymbol } from '../symbols'

export default function SymbolRow({
  symbol,
  meaning,
  unit,
  isIn,
  onChange,
  onIn,
  onOpen,
}: {
  symbol: DocumentSymbol
  meaning: string
  unit: string
  isIn: boolean
  onChange: (change: { meaning?: string; unit?: string }) => void
  onIn: (isIn: boolean) => void
  onOpen: (place: Place) => void
}) {
  const { t } = useTranslation()
  const { tex, first } = symbol
  return (
    <li className="abbr-symbol" data-out={!isIn || undefined}>
      <input
        type="checkbox"
        aria-label={t('abbr_in_list', { short: tex })}
        title={t('abbr_in_list', { short: tex })}
        checked={isIn}
        onChange={event => onIn(event.target.checked)}
      />
      <span className="abbr-symbol-math">
        <MathView tex={tex} label={tex} />
      </span>
      <OLFormControl
        className="abbr-symbol-meaning"
        aria-label={t('abbr_meaning_of', { short: tex })}
        placeholder={t('abbr_symbol_meaning')}
        value={meaning}
        maxLength={300}
        onChange={event => onChange({ meaning: event.target.value })}
      />
      <OLFormControl
        className="abbr-symbol-unit"
        aria-label={t('abbr_unit_of', { short: tex })}
        placeholder={t('abbr_unit')}
        value={unit}
        maxLength={60}
        onChange={event => onChange({ unit: event.target.value })}
      />
      <PlaceButton place={first} onOpen={onOpen} />
    </li>
  )
}
