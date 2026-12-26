import { Trans, useTranslation } from 'react-i18next'
import getMeta from '@/utils/meta'
import { isValidEmail } from '@/shared/utils/email'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'

type Props = {
  show: boolean
  handleHide: () => void
}

// Keep in sync with UrlHelper.mjs so bearer tokens in the pathname are never
// put in ?page= (and therefore never hit access logs).
const TOKEN_PATHS = [
  /^\/read\/.+/i,
  /^\/[0-9]+[a-z]{6,}(?:\/|$)/i,
  /^\/project\/[^/]+\/invite\/token(?:\/|$)/i,
  /^\/subscription\/invites\/[^/]+/i,
]

function resolvePath(path: string): string {
  const normalized = path.replace(/[\\/]+/g, '/')
  try {
    return new URL(normalized, 'https://example.invalid').pathname
  } catch {
    return normalized
  }
}

function isTokenPath(path: string): boolean {
  const normalized = path.replace(/[\\/]+/g, '/')
  let decoded = normalized
  try {
    decoded = decodeURIComponent(normalized).replace(/[\\/]+/g, '/')
  } catch {
    // keep the normalized raw path when percent-encoding is malformed
  }
  const candidates = [
    normalized,
    resolvePath(normalized),
    decoded,
    resolvePath(decoded),
  ]
  return candidates.some(candidate =>
    TOKEN_PATHS.some(re => re.test(candidate))
  )
}

// Fills the contactUsModal slot, which "Contact us" in the editor's Help
// menus opens. The button opens /report-problem, where the message is written
// and sent, in a new tab: any link followed in the editor's tab, even one
// that ends at a mailto: address, fires beforeunload, and the editor then
// treats its connection as closing. Also mounted, hidden, with the navbar, so
// it uses no editor context.
export default function ReportProblemModal({ show, handleHide }: Props) {
  const { t } = useTranslation()
  const rawEmail = getMeta('ol-ExposedSettings').adminEmail
  const trimmedEmail = typeof rawEmail === 'string' ? rawEmail.trim() : ''
  const email =
    trimmedEmail.length <= 254 &&
    isValidEmail(trimmedEmail) &&
    trimmedEmail.toLowerCase() !== 'placeholder@example.com'
      ? trimmedEmail
      : ''
  const pathname = window.location.pathname
  const reportUrl = isTokenPath(pathname)
    ? '/report-problem'
    : `/report-problem?page=${encodeURIComponent(pathname)}`

  return (
    <OLModal
      show={show}
      onHide={handleHide}
      id="report-problem-modal"
      themed={isSplitTestEnabled('themed-modals')}
    >
      <OLModalHeader closeButton>
        <OLModalTitle>{t('report_a_problem')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <p>{t('report_a_problem_info')}</p>
        {email && (
          <p className="mb-0">
            <Trans
              i18nKey="report_a_problem_or_write_to"
              values={{ email }}
              components={[<strong key="email" />]}
              shouldUnescape
              tOptions={{ interpolation: { escapeValue: true } }}
            />
          </p>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={handleHide}>
          {t('close')}
        </OLButton>
        <OLButton
          variant="primary"
          href={reportUrl}
          target="_blank"
          rel="noopener noreferrer"
        >
          {t('continue')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
