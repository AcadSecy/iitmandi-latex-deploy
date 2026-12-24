import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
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
import { editTag } from '../../util/api'
import { findTagFocusTarget, scheduleFocus } from '../../util/focus'
import { getTagColor, getTagNameError } from '../../util/tag'
import { ColorPicker } from '../color-picker/color-picker'
import { debugConsole } from '@/utils/debugging'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLForm from '@/shared/components/ol/ol-form'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import { useFeatureFlag } from '@/shared/context/split-test-context'

type EditTagModalProps = {
  id: string
  tag?: Tag
  onEdit: (tagId: string, newTagName: string, newTagColor?: string) => void
  onClose: () => void
}

export function EditTagModal({ id, tag, onEdit, onClose }: EditTagModalProps) {
  const { tags } = useProjectListContext()
  const { t } = useTranslation()
  const { isLoading, runAsync, status } = useAsync()
  const { autoFocusedRef } = useRefWithAutoFocus<HTMLInputElement>()
  const themed = useFeatureFlag('themed-modals')

  const [newTagName, setNewTagName] = useState('')
  const [serverError, setServerError] = useState<string>()
  const inFlightRef = useRef(false)
  const { selectedColor } = useSelectColor(getTagColor(tag))

  useEffect(() => {
    setNewTagName(tag?.name ?? '')
    setServerError(undefined)
  }, [tag])

  const trimmedName = newTagName.trim()
  const validationError = getTagNameError(t, tags, newTagName, tag)
  const isUnchanged =
    trimmedName === tag?.name && selectedColor === getTagColor(tag)
  const canSubmit =
    !isLoading &&
    status !== 'pending' &&
    Boolean(trimmedName) &&
    !isUnchanged &&
    !validationError

  const handleClose = useCallback(() => {
    const tagId = tag?._id
    onClose()
    if (tagId) {
      scheduleFocus(() => findTagFocusTarget(tagId, false))
    }
  }, [onClose, tag?._id])

  const runEditTag = useCallback(
    (tagId: string) => {
      if (!canSubmit || inFlightRef.current) {
        return
      }
      inFlightRef.current = true
      setServerError(undefined)
      const color = selectedColor
      runAsync(editTag(tagId, trimmedName, color))
        .then(() => {
          onEdit(tagId, trimmedName, color)
          scheduleFocus(() => findTagFocusTarget(tagId, false))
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
    },
    [canSubmit, trimmedName, selectedColor, runAsync, onEdit, t]
  )

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault()
      if (tag) {
        runEditTag(tag._id)
      }
    },
    [tag, runEditTag]
  )

  if (!tag) {
    return null
  }

  return (
    <OLModal
      show
      animation
      onHide={handleClose}
      id={id}
      backdrop="static"
      themed={themed}
      className="project-list-modal"
      initialFocus={() => autoFocusedRef.current ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('edit_tag')}</OLModalTitle>
      </OLModalHeader>

      <OLModalBody>
        <OLForm onSubmit={handleSubmit}>
          <OLFormGroup controlId="edit-tag-modal-form">
            <OLFormLabel>{t('edit_tag_name')}</OLFormLabel>
            <OLFormControl
              ref={autoFocusedRef}
              className="form-control"
              type="text"
              name="new-tag-name"
              value={newTagName}
              required
              onChange={e => {
                setNewTagName(e.target.value)
                if (serverError) {
                  setServerError(undefined)
                }
              }}
            />
          </OLFormGroup>
          <OLFormGroup>
            <OLFormLabel>{t('tag_color')}</OLFormLabel>:{' '}
            <div>
              <ColorPicker />
            </div>
          </OLFormGroup>
        </OLForm>
        {validationError && (
          <Notification content={validationError} type="error" />
        )}
        {!validationError && serverError && (
          <Notification content={serverError} type="error" />
        )}
      </OLModalBody>

      <OLModalFooter>
        <OLButton
          variant="secondary"
          onClick={handleClose}
          disabled={isLoading}
        >
          {t('cancel')}
        </OLButton>
        <OLButton
          onClick={() => runEditTag(tag._id)}
          variant="primary"
          disabled={!canSubmit}
          isLoading={isLoading}
          loadingLabel={t('saving')}
        >
          {t('save')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
