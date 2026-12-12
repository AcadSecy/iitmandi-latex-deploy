import type { TFunction } from 'i18next'
import { useTranslation } from 'react-i18next'
import type { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'
import getMeta from '@/utils/meta'
import { maxUploadSizeInMB } from '@/shared/utils/upload-refusal'

// Toasts for pasted images, shown by the editor's global toasts
// (`ide:show-toast` and `ide:dismiss-toast` window events)

export const UPLOADING_TOAST = 'paste-image:uploading'
export const FAILED_TOAST = 'paste-image:failed'
export const NOT_INSERTED_TOAST = 'paste-image:not-inserted'

// The longest file name the upload accepts
const FILE_NAME_LIMIT = 150

/** The message for an error code of `PasteImageError` */
export function pasteImageErrorText(t: TFunction, code: string): string {
  const { maxUploadSize, maxEntitiesPerProject } = getMeta('ol-ExposedSettings')
  switch (code) {
    case 'upload-too-large':
      return t('upload_too_large_max_size', {
        size: maxUploadSizeInMB(maxUploadSize),
      })
    case 'upload-blocked-by-network':
      return t('upload_blocked_by_network_filter')
    case 'not-logged-in':
      return t('session_error')
    case 'rate-limit-hit':
      return t('too_many_files_uploaded_throttled_short_period')
    case 'project_has_too_many_files':
      return t('project_has_too_many_files_limit', {
        limit: maxEntitiesPerProject,
      })
    case 'storage-quota-exceeded':
      return t('storage_quota_exceeded')
    case 'invalid_filename':
      return t('invalid_filename', { nameLimit: FILE_NAME_LIMIT })
    case 'duplicate_file_name':
      return t('file_or_folder_name_already_exists')
    case 'folder_not_found':
      return t('the_target_folder_could_not_be_found')
    case 'figures-is-a-file':
      return t('pasted_image_figures_is_a_file')
    default:
      return t('generic_something_went_wrong')
  }
}

function UploadingToast() {
  const { t } = useTranslation()
  return <span>{t('uploading_pasted_image')}</span>
}

function FailedToast({ error, message }: { error: string; message?: string }) {
  const { t } = useTranslation()
  return (
    <>
      <p>
        <b>{t('upload_failed')}</b>
      </p>
      {message || pasteImageErrorText(t, error)}
    </>
  )
}

function NotInsertedToast({ path }: { path: string }) {
  const { t } = useTranslation()
  return <span>{t('pasted_image_not_inserted', { path })}</span>
}

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: UPLOADING_TOAST,
    generator: () => ({
      content: <UploadingToast />,
      type: 'info',
      autoHide: false,
      isDismissible: true,
    }),
  },
  {
    key: FAILED_TOAST,
    generator: ({ error, message }) => ({
      content: <FailedToast error={error} message={message} />,
      type: 'error',
      autoHide: true,
      delay: 10000,
      isDismissible: true,
    }),
  },
  {
    key: NOT_INSERTED_TOAST,
    generator: ({ path }) => ({
      content: <NotInsertedToast path={path} />,
      type: 'warning',
      autoHide: true,
      delay: 10000,
      isDismissible: true,
    }),
  },
]

export default generators

export function showPasteImageToast(
  key: string,
  detail: Record<string, unknown> = {}
) {
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', { detail: { ...detail, key } })
  )
}

export function dismissPasteImageToast(handle: string) {
  window.dispatchEvent(
    new CustomEvent('ide:dismiss-toast', { detail: { handle } })
  )
}
