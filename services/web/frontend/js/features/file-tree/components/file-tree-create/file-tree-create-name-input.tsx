import { useRef, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { useFileTreeCreateName } from '../../contexts/file-tree-create-name'
import { useErrorForName } from '../../hooks/use-error-for-name'
import {
  BlockedFilenameError,
  DuplicateFilenameError,
  FilenameTooLongError,
  InvalidFilenameError,
} from '../../errors'
import {
  hasInvalidFilenameChars,
  isFilenameTooLong,
  MAX_FILENAME_LENGTH,
} from '../../util/safe-path'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import Notification from '@/shared/components/notification'

/**
 * A form component that renders a text input with label,
 * plus a validation warning and/or an error message when needed
 */
export default function FileTreeCreateNameInput({
  label,
  focusName = false,
  classes = {},
  placeholder,
  error,
  inFlight,
}: {
  label?: string
  focusName?: boolean
  classes?: {
    formGroup?: string
  }
  placeholder?: string
  error?: string | Record<string, any>
  inFlight: boolean
}) {
  const { t } = useTranslation()

  // the value is stored in a context provider, so it's available elsewhere in the form
  const { name, setName, touchedName, validName } = useFileTreeCreateName()
  const nameError = useErrorForName(error, name)
  const touchedNameRef = useRef(touchedName)
  touchedNameRef.current = touchedName

  // focus the first part of the filename if needed
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const input = inputRef.current
    if (input && focusName) {
      const { selectionStart, selectionEnd } = input
      // Defer the focus so it is not overridden while the modal is opening.
      window.requestAnimationFrame(() => {
        const input = inputRef.current
        if (!input) {
          return // The input has been unmounted before the focus could be applied.
        }
        if (touchedNameRef.current) {
          return // The name has been edited already; focusing and selecting the initial name now would clobber that edit.
        }
        if (
          input.selectionStart !== selectionStart ||
          input.selectionEnd !== selectionEnd
        ) {
          return // The selection has been changed already (e.g. a select-all ahead of deleting the name); selecting the initial name now would clobber that change.
        }
        input.focus()
        // Select the name part so that typing keeps the extension.
        input.setSelectionRange(0, input.value.lastIndexOf('.'))
      })
    }
  }, [focusName])

  const trimmedName = name.trim()

  return (
    <OLFormGroup controlId="new-doc-name" className={classes.formGroup}>
      <OLFormLabel>{label || t('file_name')}</OLFormLabel>
      <OLFormControl
        type="text"
        placeholder={placeholder || t('file_name')}
        required
        value={name}
        onChange={event => setName(event.target.value)}
        ref={inputRef}
        disabled={inFlight}
      />
      {touchedName && !validName ? (
        <div className="notification-list">
          <Notification
            type="error"
            className="row-spaced-small"
            content={
              isFilenameTooLong(trimmedName) &&
              !hasInvalidFilenameChars(trimmedName)
                ? t('file_name_too_long', { max: MAX_FILENAME_LENGTH })
                : t('files_cannot_include_invalid_characters')
            }
          />
        </div>
      ) : (
        nameError && <ErrorMessage error={nameError} />
      )}
    </OLFormGroup>
  )
}

function ErrorMessage({ error }: { error: string | Record<string, any> }) {
  const { t } = useTranslation()

  // if (typeof error === 'string') {
  //   return error
  // }

  switch (error.constructor) {
    case DuplicateFilenameError:
      return (
        <div className="notification-list">
          <Notification
            type="error"
            className="row-spaced-small"
            content={t('file_already_exists')}
          />
        </div>
      )

    case FilenameTooLongError:
      return (
        <div className="notification-list">
          <Notification
            type="error"
            className="row-spaced-small"
            content={t('file_name_too_long', { max: MAX_FILENAME_LENGTH })}
          />
        </div>
      )

    case InvalidFilenameError:
      return (
        <div className="notification-list">
          <Notification
            type="error"
            className="row-spaced-small"
            content={t('files_cannot_include_invalid_characters')}
          />
        </div>
      )

    case BlockedFilenameError:
      return (
        <div className="notification-list">
          <Notification
            type="error"
            className="row-spaced-small"
            content={t('blocked_filename')}
          />
        </div>
      )

    default:
      // return <Trans i18nKey="generic_something_went_wrong" />
      return null // other errors are displayed elsewhere
  }
}
