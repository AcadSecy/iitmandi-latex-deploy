<<<<<<< HEAD
import { useCallback, useEffect, useRef, useState } from 'react'
=======
import { useCallback, useEffect, useState } from 'react'
>>>>>>> public/f/lists-tags-and-invites
import { useTranslation } from 'react-i18next'
import { Tag } from '../../../../../../app/src/Features/Tags/types'
import {
  FetchError,
  getUserFacingMessage,
} from '../../../../infrastructure/fetch-json'
import useAsync from '../../../../shared/hooks/use-async'
import { useProjectListContext } from '../../context/project-list-context'
import { useRefWithAutoFocus } from '../../../../shared/hooks/use-ref-with-auto-focus'
import useSelectColor from '../../hooks/use-select-color'
import { createTag } from '../../util/api'
import { MAX_TAG_LENGTH } from '../../util/tag'
import { ColorPicker } from '../color-picker/color-picker'
import { debugConsole } from '@/utils/debugging'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLForm from '@/shared/components/ol/ol-form'
import Notification from '@/shared/components/notification'
import { useFeatureFlag } from '@/shared/context/split-test-context'

type CreateTagModalProps = {
  id: string
  show: boolean
  onCreate: (tag: Tag) => void
  onClose: () => void
  disableCustomColor?: boolean
}

export default function CreateTagModal({
  id,
  show,
  onCreate,
  onClose,
  disableCustomColor,
}: CreateTagModalProps) {
  const { tags } = useProjectListContext()
  const { selectedColor } = useSelectColor()
  const { t } = useTranslation()
  const { isLoading, runAsync, status } = useAsync<Tag>()
  const { autoFocusedRef } = useRefWithAutoFocus<HTMLInputElement>()
  const themed = useFeatureFlag('themed-modals')

<<<<<<< HEAD
  const [tagName, setTagName] = useState('')
  const [serverError, setServerError] = useState<string>()
  const inFlightRef = useRef(false)

  useEffect(() => {
    if (!show) {
      setTagName('')
      setServerError(undefined)
    }
  }, [show])

  const trimmedName = tagName.trim()
  const validationError = getTagNameError(t, tags, tagName)
  const canSubmit =
    status !== 'pending' && Boolean(trimmedName) && !validationError

  const runCreateTag = useCallback(() => {
    if (!canSubmit || inFlightRef.current) {
      return
    }
    inFlightRef.current = true
    setServerError(undefined)
    runAsync(createTag(trimmedName, selectedColor))
      .then(tag => {
        if (tags.some(existing => existing._id === tag._id)) {
          setServerError(
            t('tag_name_is_already_used', {
              tagName: tag.name || trimmedName,
            })
          )
          return
        }
        onCreate(tag)
      })
      .catch(err => {
        debugConsole.error(err)
        if (err instanceof FetchError && err.response?.status === 409) {
          setServerError(
            getUserFacingMessage(err) ??
              t('tag_name_is_already_used', { tagName: trimmedName })
          )
        } else {
          setServerError(t('generic_something_went_wrong'))
        }
      })
      .finally(() => {
        inFlightRef.current = false
      })
  }, [canSubmit, trimmedName, runAsync, selectedColor, tags, t, onCreate])
=======
  const [tagName, setTagName] = useState<string>()
  const [validationError, setValidationError] = useState<string>()

  const runCreateTag = useCallback(() => {
    if (tagName) {
      runAsync(createTag(tagName, selectedColor))
        .then(tag => onCreate(tag))
        .catch(debugConsole.error)
    }
  }, [runAsync, tagName, selectedColor, onCreate])
>>>>>>> public/f/lists-tags-and-invites

  const handleSubmit = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault()
      runCreateTag()
    },
    [runCreateTag]
  )

  useEffect(() => {
    if (tagName && tagName.length > MAX_TAG_LENGTH) {
      setValidationError(
        t('tag_name_cannot_exceed_characters', { maxLength: MAX_TAG_LENGTH })
      )
    } else if (tagName && tags.find(tag => tag.name === tagName)) {
      setValidationError(t('tag_name_is_already_used', { tagName }))
    } else if (validationError) {
      setValidationError(undefined)
    }
  }, [tagName, tags, t, validationError])

  if (!show) {
    return null
  }

  return (
    <OLModal
      show
      animation
      onHide={onClose}
      id={id}
      backdrop="static"
      themed={themed}
      className="project-list-modal"
      initialFocus={() => autoFocusedRef.current ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('create_new_tag')}</OLModalTitle>
      </OLModalHeader>

      <OLModalBody>
        <OLForm onSubmit={handleSubmit}>
          <OLFormGroup controlId="create-tag-modal-form">
            <OLFormLabel>{t('new_tag_name')}</OLFormLabel>
            <OLFormControl
              name="new-tag-form-name"
              value={tagName}
              onChange={e => {
                setTagName(e.target.value)
                if (serverError) {
                  setServerError(undefined)
                }
              }}
              ref={autoFocusedRef}
              required
              type="text"
            />
          </OLFormGroup>
          <OLFormGroup>
            <OLFormLabel>{t('tag_color')}</OLFormLabel>:{' '}
            <div>
              <ColorPicker disableCustomColor={disableCustomColor} />
            </div>
          </OLFormGroup>
        </OLForm>
        {validationError && (
          <Notification type="error" content={validationError} />
        )}
        {!validationError && serverError && (
          <Notification type="error" content={serverError} />
        )}
      </OLModalBody>

      <OLModalFooter>
        <OLButton
          variant="secondary"
          onClick={onClose}
          disabled={status === 'pending'}
        >
          {t('cancel')}
        </OLButton>
        <OLButton
          onClick={() => runCreateTag()}
          variant="primary"
          disabled={
            status === 'pending' || !tagName?.length || !!validationError
          }
          isLoading={isLoading}
          loadingLabel={t('creating')}
        >
          {t('create')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
