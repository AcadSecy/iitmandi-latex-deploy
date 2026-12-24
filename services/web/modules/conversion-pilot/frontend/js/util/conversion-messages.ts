import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import getMeta from '@/utils/meta'
import { maxUploadSizeInMB } from '@/shared/utils/upload-refusal'
import type { UploadResult } from './conversion-api'

export function sizeInMB(bytes: number) {
  return Math.round((bytes / (1024 * 1024)) * 10) / 10
}

// What to tell the user when a file cannot be converted, by the code the
// server gives (see ConversionJobManager.mjs)
export function useConversionMessages() {
  const { t } = useTranslation()
  const { maxUploadSize, conversionPilot } = getMeta('ol-ExposedSettings')

  const problem = useCallback(
    (code: string | undefined) => {
      switch (code) {
        case 'unsupported-type':
          return t('conversion_pilot_error_unsupported_type')
        case 'too-large':
          return t('conversion_pilot_error_too_large', {
            size: sizeInMB(conversionPilot?.maxBytes ?? 0),
          })
        case 'too-many-pages':
          return t('conversion_pilot_error_too_many_pages', {
            pages: conversionPilot?.maxPages,
          })
        case 'page-too-large':
          return t('conversion_pilot_error_page_too_large')
        case 'too-many-pixels':
          return t('conversion_pilot_error_too_many_pixels')
        case 'encrypted':
          return t('conversion_pilot_error_encrypted')
        case 'malformed':
          return t('conversion_pilot_error_malformed')
        case 'memory':
          return t('conversion_pilot_error_memory')
        case 'output-too-large':
          return t('conversion_pilot_error_too_complex')
        case 'timeout':
          return t('conversion_pilot_error_timeout')
        case 'in-progress':
          return t('conversion_pilot_error_in_progress')
        case 'busy':
          return t('conversion_pilot_error_busy')
        case 'sandbox-unavailable':
          return t('conversion_pilot_error_unavailable')
        case 'no-content':
          return t('conversion_pilot_error_no_content')
        case 'not-found':
          return t('conversion_pilot_error_expired')
        default:
          return t('conversion_pilot_error_failed')
      }
    },
    [t, conversionPilot]
  )

  // An upload refused before the app answered it, or by its session check
  const uploadRefusal = useCallback(
    (result: Extract<UploadResult<unknown>, { ok: false }>) => {
      switch (result.refusal) {
        case 'upload-blocked-by-network':
          return t('upload_blocked_by_network_filter')
        case 'upload-too-large':
          return t('upload_too_large_max_size', {
            size: maxUploadSizeInMB(maxUploadSize),
          })
        case 'rate-limit-hit':
          return t('too_many_requests')
        case 'not-logged-in':
          return t('session_error')
      }
      return result.status === 0 ? t('conversion_pilot_error_network') : null
    },
    [t, maxUploadSize]
  )

  return { problem, uploadRefusal }
}
