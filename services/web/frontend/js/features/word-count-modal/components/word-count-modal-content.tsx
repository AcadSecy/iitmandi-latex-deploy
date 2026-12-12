import { useTranslation } from 'react-i18next'
import {
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import { WordCountServer } from './word-count-server'
import { WordCountClient } from './word-count-client'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import SplitTestBadge from '@/shared/components/split-test-badge'
import { useEffect } from 'react'
import { useEditorAnalytics } from '@/shared/hooks/use-editor-analytics'
import getMeta from '@/utils/meta'

// NOTE: this component is only mounted when the modal is open
export default function WordCountModalContent({
  handleHide,
}: {
  handleHide: () => void
}) {
  const { t } = useTranslation()

  const { sendEvent } = useEditorAnalytics()

  // The client count reads the project history, which is closed to link
  // sharing viewers and read-only link members, so they keep the server count
  const countInClient =
    isSplitTestEnabled('word-count-client') &&
    !getMeta('ol-isRestrictedTokenMember')

  useEffect(() => {
    // record when the word count modal is opened
    sendEvent('word-count-opened', {
      mode: countInClient ? 'client' : 'server',
    })
  }, [sendEvent, countInClient])

  return (
    <>
      <OLModalHeader>
        <OLModalTitle>
          {t('word_count_lower')}{' '}
          <SplitTestBadge
            splitTestName="word-count-client"
            displayOnVariants={['enabled']}
          />
        </OLModalTitle>
      </OLModalHeader>

      <OLModalBody>
        {countInClient ? <WordCountClient /> : <WordCountServer />}
      </OLModalBody>

      <OLModalFooter>
        <OLButton variant="secondary" onClick={handleHide}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}
