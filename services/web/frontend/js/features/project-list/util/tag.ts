import { Tag } from '../../../../../app/src/Features/Tags/types'
import { getHueForId } from '@/shared/utils/colors'

export const MAX_TAG_LENGTH = 50

export function normalizeTagName(name: string): string {
  return name.trim().toLowerCase()
}

export function findDuplicateTag(
  tags: Tag[],
  name: string,
  excludeTagId?: string
): Tag | undefined {
  const normalized = normalizeTagName(name)
  if (!normalized) {
    return undefined
  }
  return tags.find(
    tag =>
      tag._id !== excludeTagId &&
      normalizeTagName(tag.name ?? '') === normalized
  )
}

export function getTagColor(tag?: Tag): string | undefined {
  if (!tag) {
    return undefined
  }
  return tag.color || `hsl(${getHueForId(tag._id)}, 70%, 45%)`
}
<<<<<<< HEAD

/** What is wrong with a tag name, to show to the user. `tag` is the one being edited. */
export function getTagNameError(
  t: TFunction,
  tags: Tag[],
  tagName: string | undefined,
  tag?: Tag
) {
  const name = tagName?.trim()
  if (!name) return undefined
  if (name.length > MAX_TAG_LENGTH) {
    return t('tag_name_cannot_exceed_characters', { maxLength: MAX_TAG_LENGTH })
  }
  const duplicate = findDuplicateTag(tags, name, tag?._id)
  if (duplicate) {
    return t('tag_name_is_already_used', { tagName: duplicate.name || name })
  }
  return undefined
}
=======
>>>>>>> public/f/lists-tags-and-invites
