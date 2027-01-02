import { useDeferredValue, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MagnifyingGlass } from '@phosphor-icons/react'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import { superscript } from '../../../../line-fit/frontend/js/lab-numbers'
import { Constant, findConstants } from '../constants'
import { parseUnit, unitText } from '../unit-names'
import { SmallMath } from './small-math'

/** 6.67430(15) × 10⁻¹¹ m³ kg⁻¹ s⁻² */
function constantInWords({ value, unit, exact }: Constant) {
  const [number, power] = value.split('e')
  const reading = parseUnit(unit)
  return [
    number.replace('-', '−') + (exact === 'more' ? '…' : ''),
    power ? ` × 10${superscript(Number(power))}` : '',
    unit && 'unit' in reading ? ` ${unitText(reading.unit)}` : '',
  ].join('')
}

/** Physical constants to choose from, by name, symbol or value */
export default function ConstantList({
  chosen,
  onChoose,
}: {
  chosen: Constant | null
  onChoose: (constant: Constant) => void
}) {
  const { t } = useTranslation()
  const [query, setQuery] = useState('')
  const shown = useDeferredValue(query)
  const found = useMemo(
    () => findConstants(shown, ({ id }) => t(`units_const_${id}`)),
    [shown, t]
  )
  return (
    <div className="units-constants">
      <h3 id="units-constants-title">{t('units_constants')}</h3>
      <OLFormControl
        type="search"
        aria-label={t('units_constants_search')}
        placeholder={t('units_constants_search')}
        value={query}
        onChange={event => setQuery(event.target.value)}
        // Enter in the search chooses; it does not insert
        onKeyDown={event => {
          if (event.key !== 'Enter') return
          event.preventDefault()
          if (found[0]) onChoose(found[0])
        }}
        prepend={<MagnifyingGlass size={18} aria-hidden />}
      />
      {found.length === 0 && (
        <p className="science-quiet" role="status">
          {t('units_constants_none')}
        </p>
      )}
      <ul aria-labelledby="units-constants-title">
        {found.map(constant => (
          <li key={constant.id}>
            <button
              type="button"
              aria-pressed={chosen?.id === constant.id}
              onClick={() => onChoose(constant)}
            >
              <span className="units-constant-name">
                {t(`units_const_${constant.id}`)}
                {constant.exact && (
                  <span className="units-exact">{t('units_exact')}</span>
                )}
              </span>
              <span className="units-constant-symbol">
                <SmallMath latex={constant.symbol} />
              </span>
              <span className="units-constant-value">
                {constantInWords(constant)}
              </span>
            </button>
          </li>
        ))}
      </ul>
      <p className="science-quiet units-source">
        {t('units_constants_source')}
      </p>
    </div>
  )
}
