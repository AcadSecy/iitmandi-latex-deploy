import { useTranslation } from 'react-i18next'
import { Info as InfoIcon, Warning } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { explainValue } from '../content/values'
import { ctanPage, packageInfo, PreambleLine } from '../preamble-lines'
import type { OwnDefinition } from '../read-latex'
import { DetailList, ValueList } from './explanation'

/** Every line before \begin{document}, with what it does */
export default function PreambleView({
  lines,
  own,
  canRemove,
  onRemove,
  onGoTo,
}: {
  lines: PreambleLine[]
  own: Map<string, OwnDefinition>
  /** Whether the open file is the one with these lines and can be changed */
  canRemove: boolean
  onRemove: (line: PreambleLine) => void
  onGoTo?: (line: PreambleLine) => void
}) {
  const { t } = useTranslation()
  const count = lines.filter(({ notes }) => notes.length > 0).length
  return (
    <>
      <p className="explain-latex-summary" role="status">
        {t('explain_latex_order_matters')}{' '}
        <strong>
          {count === 0
            ? t('explain_latex_all_good')
            : t('explain_latex_look_at', { number: count })}
        </strong>
      </p>
      <ol className="explain-latex-lines">
        {lines.map(line => (
          <li key={line.from} data-kind={line.kind}>
            {onGoTo ? (
              <button
                type="button"
                className="explain-latex-number"
                aria-label={t('explain_latex_go_to', { line: line.line })}
                title={t('explain_latex_go_to', { line: line.line })}
                onClick={() => onGoTo(line)}
              >
                {line.line}
              </button>
            ) : (
              <span className="explain-latex-number">{line.line}</span>
            )}
            <div className="explain-latex-line">
              <pre>
                <code>{line.source}</code>
              </pre>
              <LineText line={line} own={own} />
              {line.notes.map(({ isProblem, key, values, reason }, i) => (
                <p
                  key={i}
                  className="explain-latex-note"
                  data-problem={isProblem}
                >
                  {isProblem ? (
                    <Warning size={18} weight="fill" aria-hidden="true" />
                  ) : (
                    <InfoIcon size={18} weight="fill" aria-hidden="true" />
                  )}
                  <span>
                    {t(key, values)} {reason}
                  </span>
                </p>
              ))}
              {line.isDuplicate && canRemove && (
                <OLButton
                  variant="secondary"
                  size="sm"
                  onClick={() => onRemove(line)}
                >
                  {t('explain_latex_remove')}
                </OLButton>
              )}
            </div>
          </li>
        ))}
      </ol>
    </>
  )
}

function LineText({
  line,
  own,
}: {
  line: PreambleLine
  own: Map<string, OwnDefinition>
}) {
  const { t } = useTranslation()
  const { kind, name, info, packages, options, source, values } = line
  if (kind === 'comment') return <p>{t('explain_latex_comment')}</p>
  if (kind === 'other') {
    return (
      <p>
        {/^[\p{L}\d]/u.test(source)
          ? t('explain_latex_stray')
          : t('explain_latex_unknown_line')}
      </p>
    )
  }
  if (packages.length > 0) {
    return (
      <>
        {packages.map(pkg => {
          const known = packageInfo.get(pkg)
          const page = ctanPage(pkg)
          return (
            <p key={pkg}>
              {packages.length > 1 && (
                <>
                  <code>{pkg}</code>{' '}
                </>
              )}
              {known?.what ?? t('explain_latex_unknown_package')}{' '}
              {known?.tip && (
                <span className="explain-latex-quiet">{known.tip}</span>
              )}
              {!known && page && (
                <>
                  {t('explain_latex_more')} {page}
                </>
              )}
            </p>
          )
        })}
        {options && packages.length === 1 && (
          <DetailList details={explainValue('package', options, packages[0])} />
        )}
      </>
    )
  }
  const mine = own.get(`\\${name}`)
  if (!info) {
    return (
      <p>
        {mine
          ? t('explain_latex_own_command', {
              file: mine.path,
              line: mine.line,
            })
          : t('explain_latex_unknown')}
      </p>
    )
  }
  return (
    <>
      <p>{info.what}</p>
      <ValueList
        values={values.filter(({ text }) => text !== '' && text.length < 160)}
        pkg={name === 'hypersetup' ? 'hyperref' : undefined}
      />
    </>
  )
}
