import { lazy, Suspense } from 'react'
import { useTranslation } from 'react-i18next'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import BackToWindow from '../../../../todo-list/frontend/js/components/back-to-window'
import { useProjectReader } from '../../../../todo-list/frontend/js/use-project-reader'

const AbbreviationHelperModal = lazy(() =>
  retryImport(() => import('./abbreviation-helper-modal'))
)

export const ABBREVIATIONS_COMMAND = 'abbreviations'

// Beside the code editor, so that it also opens for readers and next to the
// PDF
function AbbreviationHelper() {
  const { t } = useTranslation()
  const title = t('toolbox_abbreviation_helper')
  const { open, show, close, isAway, stay, load, openPlace } = useProjectReader(
    ABBREVIATIONS_COMMAND,
    title
  )
  if (open) {
    return (
      <DialogGuard tool="abbreviation-helper" title={title} onClose={close}>
        <Suspense fallback={null}>
          <AbbreviationHelperModal
            load={load}
            openPlace={openPlace}
            onClose={close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  return isAway ? (
    <BackToWindow label={t('abbr_back')} onBack={show} onHide={stay} />
  ) : null
}

export default function AbbreviationHelperController() {
  // Visitors with a read-only link may not read the project's history, which
  // the texts of all files come from (as in the word count)
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('abbreviation-helper') && canRead ? (
    <AbbreviationHelper />
  ) : null
}
