import { FormEvent, useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  FetchError,
  getUserFacingMessage,
} from '../../../../infrastructure/fetch-json'
import useAsync from '../../../../shared/hooks/use-async'
import { useProjectListContext } from '../../context/project-list-context'
import { useRefWithAutoFocus } from '../../../../shared/hooks/use-ref-with-auto-focus'
import useSelectColor from '../../hooks/use-select-color'
import { deleteTag, editTag } from '../../util/api'
import { findTagFocusTarget, scheduleFocus } from '../../util/focus'
import { Tag } from '../../../../../../app/src/Features/Tags/types'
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

type ManageTagModalProps = {
  id: string
  tag?: Tag
  onEdit: (tagId: string, newTagName: string, newTagColor?: string) => void
  onDelete: (tagId: string) => void
  onClose: () => void
}

export function ManageTagModal({
  id,
  tag,
  onEdit,
  onDelete,
  onClose,
}: ManageTagModalProps) {
  const { tags } = useProjectListContext()
  const { t } = useTranslation()
  const { autoFocusedRef } = useRefWithAutoFocus<HTMLInputElement>()
  const { isLoading: isDeleteLoading, runAsync: runDeleteAsync } = useAsync()
  const { isLoading: isUpdateLoading, runAsync: runEditAsync } = useAsync()
  const [newTagName, setNewTagName] = useState('')
  const [serverError, setServerError] = useState<string>()
  const inFlightRef = useRef(false)
  const { selectedColor } = useSelectColor(getTagColor(tag))
  const themed = useFeatureFlag('themed-modals')

  useEffect(() => {
    setNewTagName(tag?.name ?? '')
    setServerError(undefined)
  }, [tag])

  const trimmedName = newTagName.trim()
  const validationError = getTagNameError(t, tags, newTagName, tag)
  const isUnchanged =
    trimmedName === tag?.name && selectedColor === getTagColor(tag)
  const canSubmit =
    !isUpdateLoading &&
    !isDeleteLoading &&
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

  const runDeleteTag = useCallback(
    (tagId: string) => {
      if (isUpdateLoading || isDeleteLoading || inFlightRef.current) {
        return
      }
      inFlightRef.current = true
      setServerError(undefined)
      runDeleteAsync(deleteTag(tagId))
        .then(() => {
          const nextTarget = findTagFocusTarget(tagId, true)
          onDelete(tagId)
          scheduleFocus(() =>
            nextTarget?.isConnected
              ? nextTarget
              : findTagFocusTarget(tagId, true)
          )
        })
        .catch(err => {
          debugConsole.error(err)
          setServerError(t('generic_something_went_wrong'))
        })
        .finally(() => {
          inFlightRef.current = false
        })
    },
    [isUpdateLoading, isDeleteLoading, runDeleteAsync, onDelete, t]
  )

  const runUpdateTag = useCallback(
    (tagId: string) => {
      if (!canSubmit || inFlightRef.current) {
        return
      }
      inFlightRef.current = true
      setServerError(undefined)
      runEditAsync(editTag(tagId, trimmedName, selectedColor))
        .then(() => {
          onEdit(tagId, trimmedName, selectedColor)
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
    [canSubmit, trimmedName, runEditAsync, selectedColor, onEdit, t]
  )

  const handleSubmit = useCallback(
    (e: FormEvent) => {
      e.preventDefault()
      if (tag) {
        runUpdateTag(tag._id)
      }
    },
    [tag, runUpdateTag]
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
          <OLFormGroup controlId="manage-tag-modal">
            <OLFormLabel>{t('manage_tag')}</OLFormLabel>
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
            <OLFormLabel>{t('tag_color')}</OLFormLabel>:<br />
            <ColorPicker disableCustomColor />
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
          variant="danger"
          onClick={() => runDeleteTag(tag._id)}
          className="me-auto"
          disabled={isDeleteLoading || isUpdateLoading}
          isLoading={isDeleteLoading}
          loadingLabel={t('deleting')}
        >
          {t('delete_tag')}
        </OLButton>
        <OLButton
          variant="secondary"
          onClick={handleClose}
          disabled={isDeleteLoading || isUpdateLoading}
        >
          {t('save_or_cancel-cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          onClick={() => runUpdateTag(tag._id)}
          disabled={!canSubmit}
          isLoading={isUpdateLoading}
          loadingLabel={t('saving')}
        >
          {t('save_or_cancel-save')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
