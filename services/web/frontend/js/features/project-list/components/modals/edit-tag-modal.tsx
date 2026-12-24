import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react'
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
<<<<<<< HEAD
import { findTagFocusTarget, scheduleFocus } from '../../util/focus'
import { findDuplicateTag, getTagColor, MAX_TAG_LENGTH } from '../../util/tag'
=======
import { getTagColor, getTagNameError } from '../../util/tag'
>>>>>>> public/f/lists-tags-and-invites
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

<<<<<<< HEAD
  const [newTagName, setNewTagName] = useState('')
  const [serverError, setServerError] = useState<string>()

=======
  const [newTagName, setNewTagName] = useState<string | undefined>()
>>>>>>> public/f/lists-tags-and-invites
  const { selectedColor } = useSelectColor(getTagColor(tag))

  useEffect(() => {
    setNewTagName(tag?.name ?? '')
    setServerError(undefined)
  }, [tag])

<<<<<<< HEAD
  const trimmedName = newTagName.trim()
  const validationError = useMemo(() => {
    if (trimmedName.length > MAX_TAG_LENGTH) {
      return t('tag_name_cannot_exceed_characters', {
        maxLength: MAX_TAG_LENGTH,
      })
    }
    const duplicate = findDuplicateTag(tags, trimmedName, tag?._id)
    if (duplicate) {
      return t('tag_name_is_already_used', {
        tagName: duplicate.name || trimmedName,
      })
    }
    return undefined
  }, [trimmedName, tags, tag?._id, t])

  const isUnchanged =
    trimmedName === tag?.name && selectedColor === getTagColor(tag)

  const handleClose = useCallback(() => {
    const tagId = tag?._id
    onClose()
    if (tagId) {
      scheduleFocus(() => findTagFocusTarget(tagId, false))
    }
  }, [onClose, tag?._id])

  const runEditTag = useCallback(
    (tagId: string) => {
      if (
        isLoading ||
        status === 'pending' ||
        !trimmedName ||
        validationError ||
        isUnchanged
      ) {
        return
=======
  const validationError = getTagNameError(t, tags, newTagName, tag)
  const canSubmit =
    status !== 'pending' &&
    Boolean(newTagName?.trim()) &&
    !(newTagName === tag?.name && selectedColor === getTagColor(tag)) &&
    !validationError

  const runEditTag = useCallback(
    (tagId: string) => {
      if (newTagName && canSubmit) {
        const name = newTagName.trim()
        const color = selectedColor
        runAsync(editTag(tagId, name, color))
          .then(() => onEdit(tagId, name, color))
          .catch(debugConsole.error)
>>>>>>> public/f/lists-tags-and-invites
      }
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
    },
<<<<<<< HEAD
    [
      isLoading,
      status,
      trimmedName,
      validationError,
      isUnchanged,
      selectedColor,
      runAsync,
      onEdit,
      t,
    ]
=======
    [runAsync, newTagName, canSubmit, selectedColor, onEdit]
>>>>>>> public/f/lists-tags-and-invites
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
<<<<<<< HEAD
          disabled={
            isLoading ||
            status === 'pending' ||
            !trimmedName ||
            isUnchanged ||
            !!validationError
          }
=======
          disabled={!canSubmit}
>>>>>>> public/f/lists-tags-and-invites
          isLoading={isLoading}
          loadingLabel={t('saving')}
        >
          {t('save')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
