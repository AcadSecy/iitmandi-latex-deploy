import { sortBy } from 'lodash'
import { memo, useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '../../../../../../shared/components/material-icon'
import useIsMounted from '../../../../../../shared/hooks/use-is-mounted'
import { ProjectActionErrorsModal } from '../../../modals/projects-action-modal'
import { useProjectListContext } from '../../../../context/project-list-context'
import useTag from '../../../../hooks/use-tag'
import { addProjectsToTag, removeProjectsFromTag } from '../../../../util/api'
import { getTagColor } from '../../../../util/tag'
import {
  OLDropdown,
  OLDropdownDivider,
  OLDropdownHeader,
  OLDropdownItem,
  OLDropdownMenu,
  OLDropdownToggle,
} from '@/shared/components/ol/ol-dropdown-menu'

function TagsDropdown() {
  const {
    tags,
    selectedProjects,
    addProjectsToTagInView,
    removeProjectsFromTagInView,
  } = useProjectListContext()
  const { t } = useTranslation()
  const { openCreateTagModal, isAssigning, CreateTagModal } = useTag()
  const isMounted = useIsMounted()
  const [errors, setErrors] = useState<
    Array<{ projectName: string; error: Error }>
  >([])
  const [isProcessing, setIsProcessing] = useState(false)
  const inFlightRef = useRef(false)
  const isBusy = isProcessing || isAssigning

  const handleOpenCreateTagModal = useCallback(
    (e: React.MouseEvent) => {
      e.preventDefault()
      openCreateTagModal()
    },
    [openCreateTagModal]
  )

  const updateTagProjects = useCallback(
    async (e: React.MouseEvent, tagId: string, removing: boolean) => {
      e.preventDefault()
      const tag = tags.find(tag => tag._id === tagId)
      const tagProjectIds = new Set(tag?.project_ids)
      const projectIds = selectedProjects
        .filter(p => removing || !tagProjectIds.has(p.id))
        .map(p => p.id)
      if (projectIds.length === 0 || inFlightRef.current || isAssigning) return
      inFlightRef.current = true
      setIsProcessing(true)
      setErrors([])
      try {
        if (removing) {
          await removeProjectsFromTag(tagId, projectIds)
          removeProjectsFromTagInView(tagId, projectIds)
        } else {
          await addProjectsToTag(tagId, projectIds)
          addProjectsToTagInView(tagId, projectIds)
        }
      } catch (error) {
        if (isMounted.current) {
          setErrors([{ projectName: tag?.name ?? '', error: error as Error }])
        }
      } finally {
        inFlightRef.current = false
        if (isMounted.current) setIsProcessing(false)
      }
    },
    [
      tags,
      selectedProjects,
      isAssigning,
      isMounted,
      addProjectsToTagInView,
      removeProjectsFromTagInView,
    ]
  )

  const allSelectedByTagId = useMemo(
    () =>
      new Map(
        tags.map(tag => {
          const ids = new Set(tag.project_ids)
          return [tag._id, selectedProjects.every(p => ids.has(p.id))]
        })
      ),
    [tags, selectedProjects]
  )

  return (
    <>
      <OLDropdown align="end" autoClose="outside">
        <OLDropdownToggle
          id="project-tools-tags-dropdown"
          variant="secondary"
          aria-label={t('tags')}
        >
          <MaterialIcon type="label" className="align-text-top" />
        </OLDropdownToggle>
        <OLDropdownMenu
          flip={false}
          data-testid="project-tools-tags-dropdown-menu"
        >
          <OLDropdownHeader>{t('add_to_tag')}</OLDropdownHeader>
          {sortBy(tags, tag => tag.name?.toLowerCase()).map(tag => (
            <li role="none" key={tag._id}>
              <OLDropdownItem
                onClick={e =>
                  updateTagProjects(
                    e,
                    tag._id,
                    allSelectedByTagId.get(tag._id) === true
                  )
                }
                disabled={isBusy}
                aria-label={t('add_or_remove_project_from_tag', {
                  tagName: tag.name,
                })}
                as="button"
                tabIndex={-1}
                leadingIcon={
                  allSelectedByTagId.get(tag._id) ? (
                    'check'
                  ) : (
                    <OLDropdownItem.EmptyLeadingIcon />
                  )
                }
                translate="no"
              >
                <div className="badge-tag-content">
                  <span className="badge-prepend">
                    <i
                      className="badge-tag-circle align-self-center ms-0"
                      style={{ backgroundColor: getTagColor(tag) }}
                    />
                  </span>
                  <span className="text-truncate">{tag.name}</span>
                </div>
              </OLDropdownItem>
            </li>
          ))}
          <OLDropdownDivider />
          <li role="none">
            <OLDropdownItem
              onClick={handleOpenCreateTagModal}
              as="button"
              tabIndex={-1}
            >
              {t('create_new_tag')}
            </OLDropdownItem>
          </li>
        </OLDropdownMenu>
      </OLDropdown>
      <CreateTagModal id="toolbar-create-tag-modal" />
      <ProjectActionErrorsModal errors={errors} onClose={() => setErrors([])} />
    </>
  )
}

export default memo(TagsDropdown)
