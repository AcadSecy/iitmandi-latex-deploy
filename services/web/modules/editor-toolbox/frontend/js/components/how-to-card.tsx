import { useTranslation } from 'react-i18next'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import type { HowTo } from '../how-to'

export default function HowToCard({ howTo }: { howTo: HowTo }) {
  const { t } = useTranslation()
  const { id, name, preamble, body, note } = howTo
  return (
    <li className="toolbox-how">
      <h5 className="toolbox-how-name">{name}</h5>
      {preamble && (
        <Lines
          id={`${id}-preamble`}
          label={t('toolbox_in_preamble')}
          code={preamble}
        />
      )}
      {body && (
        <Lines id={`${id}-text`} label={t('toolbox_in_text')} code={body} />
      )}
      {note && <p className="toolbox-how-note">{note}</p>}
    </li>
  )
}

function Lines({
  id,
  label,
  code,
}: {
  id: string
  label: string
  code: string
}) {
  return (
    <div className="toolbox-how-lines" role="group" aria-label={label}>
      <div className="toolbox-how-label">
        <span>{label}</span>
        <CopyToClipboard
          content={code}
          tooltipId={`toolbox-copy-${id}`}
          kind="button"
        />
      </div>
      <pre translate="no">
        <code>{code}</code>
      </pre>
    </div>
  )
}
