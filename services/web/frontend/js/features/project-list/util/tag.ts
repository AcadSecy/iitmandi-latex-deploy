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
