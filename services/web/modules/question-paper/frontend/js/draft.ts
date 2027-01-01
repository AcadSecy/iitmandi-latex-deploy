import localStorage from '@/infrastructure/local-storage'
import { Paper } from './paper'

// The unfinished paper, kept in this browser alone: one new paper for each
// project, and the changes to one that is there.
const FORMAT = 1
type Stored = { format: number; base: string | null; paper: Paper }

const keyOf = (projectId: string, base: string | null) =>
  `question-paper:${projectId}${base === null ? '' : ':changes'}`

/** A short mark of a text, to see whether it is still the same one */
export function markOf(text: string) {
  let mark = 5381
  for (let i = 0; i < text.length; i++) {
    mark = (mark * 33 + text.charCodeAt(i)) | 0
  }
  return `${text.length}-${mark >>> 0}`
}

/**
 * The draft for a paper that is read from the text with the mark `base`, or
 * with null the draft of a new paper.
 */
export function readDraft(projectId: string, base: string | null) {
  const stored: Stored | null = localStorage.getItem(keyOf(projectId, base))
  return stored?.format === FORMAT &&
    stored.base === base &&
    Array.isArray(stored.paper?.items) &&
    stored.paper.heading
    ? stored.paper
    : null
}

export function keepDraft(
  projectId: string,
  base: string | null,
  paper: Paper
) {
  const stored: Stored = { format: FORMAT, base, paper }
  localStorage.setItem(keyOf(projectId, base), stored)
}

export const dropDraft = (projectId: string, base: string | null) =>
  localStorage.removeItem(keyOf(projectId, base))
