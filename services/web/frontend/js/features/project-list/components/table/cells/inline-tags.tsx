import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Tag as TagType } from '../../../../../../../app/src/Features/Tags/types'
import useIsMounted from '../../../../../shared/hooks/use-is-mounted'
import { ProjectActionErrorsModal } from '../../modals/projects-action-modal'
import { useProjectListContext } from '../../../context/project-list-context'
import { removeProjectFromTag } from '../../../util/api'
import { getTagColor } from '../../../util/tag'
import OLTag from '@/shared/components/ol/ol-tag'

type InlineTagsProps = {
  projectId: string
  className?: string
}

function InlineTags({ projectId, ...props }: InlineTagsProps) {
  const { tags } = useProjectListContext()

  return (
    <span {...props}>
      {tags
        .filter(tag => tag.project_ids?.includes(projectId))
        .map(tag => (
          <InlineTag tag={tag} projectId={projectId} key={tag._id} />
        ))}
    </span>
  )
}

type InlineTagProps = {
  tag: TagType
  projectId: string
}

function InlineTag({ tag, projectId }: InlineTagProps) {
  const { t } = useTranslation()
  const { selectTag, removeProjectFromTagInView } = useProjectListContext()
  const isMounted = useIsMounted()
  const [error, setError] = useState<Error | null>(null)

  const handleRemoveTag = useCallback(
    async (tagId: string, projectId: string) => {
      try {
        await removeProjectFromTag(tagId, projectId)
        removeProjectFromTagInView(tagId, projectId)
      } catch (err) {
        if (isMounted.current) setError(err as Error)
      }
    },
    [removeProjectFromTagInView, isMounted]
  )
  return (
    <>
      <OLTag
        prepend={
          <i
            className="badge-tag-circle"
            style={{ backgroundColor: getTagColor(tag) }}
          />
        }
        contentProps={{
          'aria-label': t('select_tag', { tagName: tag.name }),
          onClick: () => selectTag(tag._id),
        }}
        closeBtnProps={{
          onClick: () => handleRemoveTag(tag._id, projectId),
        }}
        className="ms-2 badge-themed"
        translate="no"
      >
        {tag.name}
      </OLTag>
      {error && (
        <ProjectActionErrorsModal
          errors={[{ projectName: tag.name, error }]}
          onClose={() => setError(null)}
        />
      )}
    </>
  )
}

export default InlineTags
