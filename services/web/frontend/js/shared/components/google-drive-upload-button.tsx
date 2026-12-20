import { useCallback, useEffect, useState } from 'react'
import type Uppy from '@uppy/core'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import useIsMounted from '@/shared/hooks/use-is-mounted'
import { debugConsole } from '@/utils/debugging'
import { holdOutsideDialog } from '@/shared/utils/outside-dialog'
import {
  chooseGoogleDriveFile,
  getGoogleDrivePickerConfig,
  GoogleDriveError,
  type GoogleDrivePickerConfig,
  loadGoogleDriveApis,
  type PickedDriveFile,
} from '@/shared/utils/google-drive-picker'

type GoogleDriveUploadButtonProps = {
  // the upload dialog's own Uppy instance: a file from Drive goes through the
  // same restrictions, encoding, chunking and error messages as one from the
  // computer
  uppy: Uppy<any, any>
  // only offer these types in the Picker
  mimeTypes?: string[]
  className?: string
}

// "Upload from Google Drive", shown only when the Google values are set (see
// deploy/server/README.md, Google Drive uploads).
export default function GoogleDriveUploadButton(
  props: GoogleDriveUploadButtonProps
) {
  const [config] = useState(getGoogleDrivePickerConfig)
  if (!config) {
    return null
  }
  return <GoogleDriveUploadButtonWithConfig config={config} {...props} />
}

// Uppy 3 has validateRestrictions(), but its type definitions leave it out.
type UppyRestrictionCheck = {
  validateRestrictions: (
    file: Record<string, unknown>
  ) => (Error & { isUserFacing?: boolean }) | null
}

// Checks the Drive file against the dialog's restrictions before downloading
// it, so that a file Uppy would refuse (too large, or not a .zip for a new
// project) is not downloaded first. Uppy shows the same message as for a file
// from the computer.
function acceptedByUppy(uppy: Uppy<any, any>, file: PickedDriveFile) {
  const dot = file.name.lastIndexOf('.')
  const error = (uppy as unknown as UppyRestrictionCheck).validateRestrictions({
    name: file.name,
    type: file.mimeType,
    extension: dot > 0 ? file.name.slice(dot + 1) : '',
    size: file.sizeBytes ?? null,
    meta: {},
  })
  if (!error) {
    return true
  }
  if (error.isUserFacing !== false) {
    uppy.info(error.message, 'error', 5000)
  }
  return false
}

function addFileToUppy(uppy: Uppy<any, any>, file: File) {
  try {
    uppy.addFile({
      name: file.name,
      type: file.type,
      data: file,
      source: 'GoogleDrive',
      isRemote: false,
    })
  } catch (error) {
    // Uppy has already shown why it refused the file, as it does for a file
    // from the computer
    debugConsole.warn(error)
  }
}

function GoogleDriveUploadButtonWithConfig({
  config,
  uppy,
  mimeTypes,
  className,
}: GoogleDriveUploadButtonProps & { config: GoogleDrivePickerConfig }) {
  const { t } = useTranslation()
  const isMounted = useIsMounted()
  const [status, setStatus] = useState<'idle' | 'choosing' | 'downloading'>(
    'idle'
  )
  const [error, setError] = useState<GoogleDriveError | null>(null)

  useEffect(() => {
    // Load Google's scripts as soon as the dialog opens, so that a click can
    // open the sign-in pop-up at once: browsers block pop-ups that open long
    // after the click.
    loadGoogleDriveApis().catch(() => {
      // reported if the user clicks the button
    })
  }, [])

  const handleClick = useCallback(async () => {
    setError(null)
    setStatus('choosing')
    // let the user type in the Picker, which is drawn over our modal
    const releaseFocus = holdOutsideDialog()
    try {
      const file = await chooseGoogleDriveFile({
        config,
        mimeTypes,
        onPicked: picked => {
          releaseFocus()
          if (picked && isMounted.current) {
            setStatus('downloading')
          }
        },
        accept: picked => acceptedByUppy(uppy, picked),
      })
      // the dialog may have been closed during the download
      if (file && isMounted.current) {
        addFileToUppy(uppy, file)
      }
    } catch (err) {
      if (!isMounted.current) {
        return
      }
      if (err instanceof GoogleDriveError) {
        if (err.code !== 'cancelled') {
          setError(err)
        }
      } else {
        debugConsole.error(err)
        setError(new GoogleDriveError('download-failed'))
      }
    } finally {
      releaseFocus()
      if (isMounted.current) {
        setStatus('idle')
      }
    }
  }, [config, mimeTypes, uppy, isMounted])

  return (
    <div className={classNames('google-drive-upload', className)}>
      {error && (
        <Notification
          type="error"
          ariaLive="polite"
          className="mb-2"
          content={<GoogleDriveErrorMessage error={error} />}
        />
      )}
      <OLButton
        variant="secondary"
        leadingIcon="add_to_drive"
        onClick={handleClick}
        isLoading={status !== 'idle'}
        loadingLabel={
          status === 'downloading'
            ? t('downloading_from_google_drive')
            : t('upload_from_google_drive')
        }
      >
        {t('upload_from_google_drive')}
      </OLButton>
    </div>
  )
}

function GoogleDriveErrorMessage({ error }: { error: GoogleDriveError }) {
  const { t } = useTranslation()
  switch (error.code) {
    case 'native-file':
      return (
        <>{t('google_drive_native_file', { name: error.fileName ?? '' })}</>
      )
    case 'sign-in-failed':
      return <>{t('google_drive_sign_in_failed')}</>
    case 'unavailable':
      return <>{t('google_drive_unavailable')}</>
    default:
      return <>{t('google_drive_download_failed')}</>
  }
}
