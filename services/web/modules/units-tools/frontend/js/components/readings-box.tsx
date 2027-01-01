import { useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import {
  labNumber,
  textNumber,
} from '../../../../line-fit/frontend/js/lab-numbers'
import { meanOf, readReadings } from '../propagation'

/** Repeated readings of one quantity: the mean and its standard error */
export default function ReadingsBox({
  name,
  onUse,
}: {
  name: string
  onUse: (value: string, error: string) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState('')
  const { numbers, bad } = useMemo(() => readReadings(text), [text])
  const result = useMemo(() => meanOf(numbers), [numbers])
  // two digits of the error, so that no rounding adds up
  const rounded = result && labNumber(result.mean, result.standardError, 2)
  const use = () => {
    if (!rounded) return
    const power = rounded.exponent ? `e${rounded.exponent}` : ''
    onUse(
      rounded.value + power,
      rounded.error === null ? '' : rounded.error + power
    )
  }
  return (
    <div className="units-readings">
      <label htmlFor={id} className="science-label">
        {t('units_readings_of', { name })}
      </label>
      <OLFormControl
        as="textarea"
        id={id}
        rows={3}
        value={text}
        placeholder="2.01  2.03  1.99  2.02"
        onChange={event => setText(event.target.value)}
      />
      <div role="status">
        {bad.length > 0 && (
          <p className="science-problem">
            {t('units_readings_bad', { text: bad.slice(0, 3).join(', ') })}
          </p>
        )}
        {rounded && (
          <p>
            {t('units_readings_mean', {
              count: result.count,
              mean: textNumber(rounded),
              deviation: textNumber(labNumber(result.deviation, null)),
            })}
          </p>
        )}
        {numbers.length === 1 && (
          <p className="science-quiet">{t('units_readings_few')}</p>
        )}
      </div>
      <OLButton
        variant="secondary"
        size="sm"
        disabled={!rounded || bad.length > 0}
        onClick={use}
      >
        {t('units_readings_use')}
      </OLButton>
    </div>
  )
}
