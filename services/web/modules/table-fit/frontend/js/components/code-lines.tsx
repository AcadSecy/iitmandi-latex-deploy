import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { CodeLine } from '../latex-tokens'

const AROUND = 1

/** Some code with its changed lines marked; long parts without any are short */
export default function CodeLines({
  title,
  lines,
  kind,
}: {
  title: string
  lines: CodeLine[]
  kind: 'before' | 'after'
}) {
  const { t } = useTranslation()
  const shown = lines.map((_, index) =>
    lines
      .slice(Math.max(0, index - AROUND), index + AROUND + 1)
      .some(({ changed, near }) => changed || near)
  )
  // one line that is left out takes as much room as the note about it
  shown.forEach((show, index) => {
    if (!show && shown[index - 1] !== false && shown[index + 1] !== false) {
      shown[index] = true
    }
  })
  return (
    <figure className="table-fit-code">
      <figcaption>{title}</figcaption>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0} aria-label={title} data-testid={`table-fit-${kind}`}>
        {lines.map(({ text, changed }, index) => {
          if (!shown[index]) {
            if (index > 0 && !shown[index - 1]) return null
            let count = 0
            while (shown[index + count] === false) count++
            return (
              <span key={index} className="table-fit-same">
                {t('table_fit_same_lines', { lines: count })}
              </span>
            )
          }
          return (
            <Fragment key={index}>
              {changed ? (
                <mark className={`table-fit-${kind}`}>{text}</mark>
              ) : (
                <span>{text || ' '}</span>
              )}
            </Fragment>
          )
        })}
      </pre>
    </figure>
  )
}
