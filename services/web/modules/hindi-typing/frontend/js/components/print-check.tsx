import { useTranslation } from 'react-i18next'
import { CheckCircle, Info, Warning } from '@phosphor-icons/react'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import { COMPILER_NAMES } from '@/shared/utils/compiler-names'
import type { Printing } from '../printing'

const ICONS = { good: CheckCircle, note: Info, warning: Warning }

function Line({
  kind,
  children,
}: {
  kind: keyof typeof ICONS
  children: React.ReactNode
}) {
  const Icon = ICONS[kind]
  return (
    <div className={`hindi-typing-check hindi-typing-check-${kind}`}>
      <Icon
        size={20}
        weight={kind === 'good' ? 'fill' : 'regular'}
        aria-hidden
      />
      <div>{children}</div>
    </div>
  )
}

/** Says whether the PDF will show Hindi, and what is missing for it */
export default function PrintCheck({
  printing,
  addLines,
  onAddLines,
}: {
  printing: Printing
  addLines: boolean
  onAddLines: (add: boolean) => void
}) {
  const { t } = useTranslation()
  const { font, lines, compiler, compilerName, mainPath } = printing
  const code = lines.join('\n')
  const name = COMPILER_NAMES[compilerName as keyof typeof COMPILER_NAMES]
  const willSwitch = compiler === 'switches' && (font !== 'here' || addLines)
  return (
    <section className="hindi-typing-print">
      <h3>{t('hindi_typing_print_title')}</h3>
      {font === 'ready' && (
        <Line kind="good">{t('hindi_typing_font_ready')}</Line>
      )}
      {font === 'here' && (
        <Line kind={addLines ? 'good' : 'warning'}>
          <OLFormCheckbox
            id="hindi-typing-add-lines"
            label={t('hindi_typing_add_lines')}
            checked={addLines}
            onChange={event => onAddLines(event.target.checked)}
          />
          <details>
            <summary>{t('hindi_typing_show_lines')}</summary>
            <pre>
              <code>{code}</code>
            </pre>
          </details>
        </Line>
      )}
      {font === 'elsewhere' && (
        <Line kind="warning">
          {mainPath
            ? t('hindi_typing_lines_in_file', { file: mainPath })
            : t('hindi_typing_lines_in_main')}
          <pre>
            <code>{code}</code>
          </pre>
          <CopyToClipboard
            content={code}
            tooltipId="hindi-typing-copy"
            kind="text"
          />
        </Line>
      )}
      {compiler === 'yes' && (
        <Line kind="good">
          {name
            ? t('hindi_typing_compiler_ready', { compiler: name })
            : t('hindi_typing_compiler_fine')}
        </Line>
      )}
      {compiler === 'switches' && (
        <Line kind={willSwitch ? 'note' : 'warning'}>
          {t('hindi_typing_compiler_switches')}
        </Line>
      )}
      {compiler === 'no' && (
        <Line kind="warning">{t('hindi_typing_compiler_change')}</Line>
      )}
      {compiler === 'named' && (
        <Line kind="warning">{t('hindi_typing_compiler_named')}</Line>
      )}
    </section>
  )
}
