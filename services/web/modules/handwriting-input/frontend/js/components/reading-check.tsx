import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Recognition } from '../recognition'
import TypesetMath from './typeset-math'

// The LaTeX as read, with the doubtful parts marked
export function MarkedLatex({
  latex,
  unsure,
}: {
  latex: string
  unsure: [number, number][]
}) {
  const parts: React.ReactNode[] = []
  let done = 0
  for (const [start, end] of unsure) {
    parts.push(latex.slice(done, start))
    parts.push(<mark key={start}>{latex.slice(start, end)}</mark>)
    done = end
  }
  return (
    <code style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
      {parts}
      {latex.slice(done)}
    </code>
  )
}

function OtherReading({
  latex,
  chosen,
  onChoose,
}: {
  latex: string
  chosen: boolean
  onChoose: () => void
}) {
  const [shown, setShown] = useState(true)
  if (!shown) return null
  return (
    <button
      type="button"
      className="handwriting-reading"
      aria-pressed={chosen}
      aria-label={latex}
      onClick={onChoose}
      style={{
        maxWidth: '100%',
        overflowX: 'auto',
        padding: '4px 10px',
        color: 'var(--content-primary-themed)',
        background: 'var(--bg-secondary-themed)',
        border: '2px solid',
        borderColor: chosen
          ? 'var(--border-active-themed, var(--green-50))'
          : 'var(--border-divider-themed)',
        borderRadius: 4,
      }}
    >
      <TypesetMath latex={latex} onChecked={(_, ok) => setShown(ok)} />
    </button>
  )
}

// What to check when the reading is not sure: the doubtful symbols, and the
// other ways the same ink can be read
export default function ReadingCheck({
  reading,
  latex,
  onChoose,
}: {
  reading: Recognition
  latex: string
  onChoose: (latex: string) => void
}) {
  const { t } = useTranslation()
  const { unsure = [], others = [] } = reading
  if (unsure.length === 0) return null

  return (
    <div className="mb-2">
      {latex === reading.latex && (
        <p className="mb-2">
          {t('handwriting_check_marked')}{' '}
          <MarkedLatex latex={reading.latex} unsure={unsure} />
        </p>
      )}
      {others.length > 0 && (
        <div role="group" aria-label={t('handwriting_other_readings')}>
          <p className="mb-1">{t('handwriting_other_readings')}</p>
          <div className="d-flex flex-wrap gap-2">
            {[...new Set([reading.latex, ...others])]
              .filter(Boolean)
              .map(other => (
                <OtherReading
                  key={other}
                  latex={other}
                  chosen={other === latex}
                  onChoose={() => onChoose(other)}
                />
              ))}
          </div>
        </div>
      )}
    </div>
  )
}
