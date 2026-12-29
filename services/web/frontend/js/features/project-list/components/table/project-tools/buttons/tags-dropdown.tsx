import { sortBy } from 'lodash'
import { memo, useCallback, useRef, useState } from 'react'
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
import { Tag } from '../../../../../../../../app/src/Features/Tags/types'

function TagsDropdown() {
  const {
    tags,
    selectedProjects,
    addProjectToTagInView,
    removeProjectFromTagInView,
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
      const projectIds = selectedProjects
        .filter(p => removing || !tag?.project_ids?.includes(p.id))
        .map(p => p.id)
      if (projectIds.length === 0 || inFlightRef.current || isAssigning) return
      inFlightRef.current = true
      setIsProcessing(true)
      setErrors([])
      try {
        if (removing) {
          await removeProjectsFromTag(tagId, projectIds)
          projectIds.forEach(id => removeProjectFromTagInView(tagId, id))
        } else {
          await addProjectsToTag(tagId, projectIds)
          projectIds.forEach(id => addProjectToTagInView(tagId, id))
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
      addProjectToTagInView,
      removeProjectFromTagInView,
    ]
  )

  const containsAllSelectedProjects = useCallback(
    (tag: Tag) => {
      for (const project of selectedProjects) {
        if (!(tag.project_ids || []).includes(project.id)) {
          return false
        }
      }
      return true
    },
    [selectedProjects]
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
                    containsAllSelectedProjects(tag)
                  )
                }
                disabled={isBusy}
                aria-label={t('add_or_remove_project_from_tag', {
                  tagName: tag.name,
                })}
                as="button"
                tabIndex={-1}
                leadingIcon={
                  containsAllSelectedProjects(tag) ? (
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
