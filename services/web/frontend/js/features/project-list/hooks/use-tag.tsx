import { useState, useCallback, useMemo, useRef } from 'react'
import { useProjectListContext } from '../context/project-list-context'
import { Tag } from '../../../../../app/src/Features/Tags/types'
import CreateTagModal from '../components/modals/create-tag-modal'
import { EditTagModal } from '../components/modals/edit-tag-modal'
import DeleteTagModal from '../components/modals/delete-tag-modal'
import { ManageTagModal } from '../components/modals/manage-tag-modal'
import { ProjectActionErrorsModal } from '../components/modals/projects-action-modal'
import useIsMounted from '../../../shared/hooks/use-is-mounted'
import { find } from 'lodash'
import { addProjectsToTag } from '../util/api'

function useTag() {
  const {
    tags,
    selectTag,
    addTag,
    updateTag,
    deleteTag,
    selectedProjects,
    addProjectToTagInView,
  } = useProjectListContext()
  const [creatingTag, setCreatingTag] = useState<boolean>(false)
  const [editingTag, setEditingTag] = useState<Tag>()
  const [deletingTag, setDeletingTag] = useState<Tag>()
  const [assignErrors, setAssignErrors] = useState<
    Array<{ projectName: string; error: Error }>
  >([])
  const [isAssigning, setIsAssigning] = useState(false)
  const isMounted = useIsMounted()

  const handleSelectTag = useCallback(
    (e: React.MouseEvent, tagId: string) => {
      e.preventDefault()
      selectTag(tagId)
    },
    [selectTag]
  )

  const openCreateTagModal = useCallback(() => {
    setCreatingTag(true)
  }, [setCreatingTag])

  const onCreate = useCallback(
    async (tag: Tag) => {
      setCreatingTag(false)
      addTag(tag)
      const projectIds = selectedProjects.map(project => project.id)
      if (projectIds.length === 0) return
      setIsAssigning(true)
      try {
        await addProjectsToTag(tag._id, projectIds)
        for (const projectId of projectIds) {
          addProjectToTagInView(tag._id, projectId)
        }
      } catch (error) {
        if (isMounted.current) {
          setAssignErrors([{ projectName: tag.name, error: error as Error }])
        }
      } finally {
        if (isMounted.current) setIsAssigning(false)
      }
    },
    [addTag, selectedProjects, addProjectToTagInView, isMounted]
  )

  const handleEditTag = useCallback(
    (e: React.MouseEvent, tagId: string) => {
      e.preventDefault()
      const tag = find(tags, ['_id', tagId])
      if (tag) {
        setEditingTag(tag)
      }
    },
    [tags, setEditingTag]
  )

  const onUpdate = useCallback(
    (tagId: string, newTagName: string, newTagColor?: string) => {
      updateTag(tagId, newTagName, newTagColor)
      setEditingTag(undefined)
    },
    [updateTag, setEditingTag]
  )

  const handleDeleteTag = useCallback(
    (e: React.MouseEvent, tagId: string) => {
      e.preventDefault()
      const tag = find(tags, ['_id', tagId])
      if (tag) {
        setDeletingTag(tag)
      }
    },
    [tags, setDeletingTag]
  )

  const onDelete = useCallback(
    (tagId: string) => {
      deleteTag(tagId)
      setDeletingTag(undefined)
    },
    [deleteTag, setDeletingTag]
  )

  const handleManageTag = useCallback(
    (e: React.MouseEvent, tagId: string) => {
      e.preventDefault()
      const tag = find(tags, ['_id', tagId])
      if (tag) {
        setEditingTag(tag)
      }
    },
    [tags, setEditingTag]
  )

  const onManageEdit = useCallback(
    (tagId: string, newTagName: string, newTagColor?: string) => {
      updateTag(tagId, newTagName, newTagColor)
      setEditingTag(undefined)
    },
    [updateTag, setEditingTag]
  )

  const onManageDelete = useCallback(
    (tagId: string) => {
      deleteTag(tagId)
      setEditingTag(undefined)
    },
    [deleteTag, setEditingTag]
  )

  const createModalPropsRef = useRef({
    creatingTag,
    onCreate,
    assignErrors,
    setCreatingTag,
    setAssignErrors,
  })
  createModalPropsRef.current = {
    creatingTag,
    onCreate,
    assignErrors,
    setCreatingTag,
    setAssignErrors,
  }

  const CreateModal = useMemo(
    () =>
      function CreateModal({
        id,
        disableCustomColor,
      }: {
        id: string
        disableCustomColor?: boolean
      }) {
        const props = createModalPropsRef.current
        return (
          <>
            <CreateTagModal
              id={id}
              show={props.creatingTag}
              onCreate={props.onCreate}
              onClose={() => props.setCreatingTag(false)}
              disableCustomColor={disableCustomColor}
            />
            <ProjectActionErrorsModal
              errors={props.assignErrors}
              onClose={() => props.setAssignErrors([])}
            />
          </>
        )
      },
    []
  )

  function EditModal({ id }: { id: string }) {
    return (
      <EditTagModal
        id={id}
        tag={editingTag}
        onEdit={onUpdate}
        onClose={() => setEditingTag(undefined)}
      />
    )
  }

  function DeleteModal({ id }: { id: string }) {
    return (
      <DeleteTagModal
        id={id}
        tag={deletingTag}
        onDelete={onDelete}
        onClose={() => setDeletingTag(undefined)}
      />
    )
  }

  function ManageModal({ id }: { id: string }) {
    return (
      <ManageTagModal
        id={id}
        tag={editingTag}
        onEdit={onManageEdit}
        onDelete={onManageDelete}
        onClose={() => setEditingTag(undefined)}
      />
    )
  }

  return {
    handleSelectTag,
    openCreateTagModal,
    handleEditTag,
    handleDeleteTag,
    handleManageTag,
    isAssigning,
    CreateTagModal: CreateModal,
    EditTagModal: EditModal,
    DeleteTagModal: DeleteModal,
    ManageTagModal: ManageModal,
  }
}

export default useTag
