import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Check, Copy } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { debugConsole } from '@/utils/debugging'

/** A result as plain text, to copy into a chat */
export default function ShareText({ text }: { text: string }) {
  const { t } = useTranslation()
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
    } catch (error) {
      debugConsole.error(error)
    }
  }

  return (
    <div className="latex-practice-share">
      <pre tabIndex={0} aria-label={t('latex_practice_result_to_share')}>
        {text}
      </pre>
      {navigator.clipboard ? (
        <OLButton
          variant="primary"
          onClick={copy}
          leadingIcon={
            copied ? <Check size={18} weight="bold" /> : <Copy size={18} />
          }
        >
          {copied ? t('copied') : t('latex_practice_copy_result')}
        </OLButton>
      ) : (
        <p>{t('latex_practice_select_to_copy')}</p>
      )}
    </div>
  )
}
