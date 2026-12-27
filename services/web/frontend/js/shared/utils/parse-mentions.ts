import { UserId } from '@ol-types/user'

export type MentionSegment =
  | { type: 'text'; value: string }
  | { type: 'mention'; userId: UserId }

export const MENTION_REGEX = /@\[([a-f0-9]{24})\]/g

export function parseMentions(content: string): MentionSegment[] {
  const segments: MentionSegment[] = []
  let lastIndex = 0

  for (const match of content.matchAll(MENTION_REGEX)) {
    const matchStart = match.index
    if (matchStart > lastIndex) {
      segments.push({
        type: 'text',
        value: content.slice(lastIndex, matchStart),
      })
    }
    segments.push({ type: 'mention', userId: match[1] as UserId })
    lastIndex = matchStart + match[0].length
  }

  if (lastIndex < content.length) {
    segments.push({ type: 'text', value: content.slice(lastIndex) })
  }

  return segments
}

export function countMentionedUsers(content: string): number {
  const userIds = new Set<string>()

  for (const match of content.matchAll(MENTION_REGEX)) {
    userIds.add(match[1])
  }

  return userIds.size
}

const MENTION_RAW_LENGTH = 27 // @[ + 24 hex chars + ]

function sliceText(text: string, limit: number): string {
  const segments = Intl.Segmenter
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)
    : undefined
  let end = segments?.containing(limit)?.index ?? limit

  while (end > 0) {
    const before = text.slice(0, end)
    const after = text.slice(end)
    // Older Unicode segmentation can put a break inside a Hindi conjunct.
    const splitsConjunct =
      /\u094d\u200d?$/.test(before) &&
      /^(?=\p{L})\p{Script=Devanagari}/u.test(after)
    const splitsCharacter =
      !segments &&
      (/^[\p{M}\u200c\u200d\udc00-\udfff]/u.test(after) ||
        (/\u200d$/.test(before) && /^\p{Extended_Pictographic}/u.test(after)))
    if (!splitsConjunct && !splitsCharacter) break

    end = segments?.containing(end - 1)?.index ?? end - 1
  }
  return text.slice(0, end)
}

export function sliceMentionSegments(
  segments: MentionSegment[],
  limit: number
): MentionSegment[] {
  const result: MentionSegment[] = []
  let consumed = 0

  for (const segment of segments) {
    if (consumed >= limit) break

    const length =
      segment.type === 'text' ? segment.value.length : MENTION_RAW_LENGTH
    const remaining = limit - consumed

    if (length <= remaining) {
      result.push(segment)
      consumed += length
      continue
    }

    if (segment.type === 'text') {
      const sliced = sliceText(segment.value, remaining)
      if (sliced) {
        result.push({ type: 'text', value: sliced })
      }
    }
    break
  }

  return result
}
