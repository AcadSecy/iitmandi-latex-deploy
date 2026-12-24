import RangesTracker from '@overleaf/ranges-tracker'

// Keep in step with MAX_CHANGES and MAX_COMMENTS in document-updater's
// RangesManager
export const MAX_TRACKED_CHANGES = 2000
export const MAX_COMMENTS = 500

// As the server calls it. The editor has a message for it.
export const TOO_MANY_RANGES = 'too many comments or tracked changes'

export type TextOperation = { p: number; i?: string; d?: string; u?: boolean }

/**
 * Whether a file would have more tracked changes than the server takes after
 * a user makes these changes while suggesting. The server passes such an
 * update on to everyone before it refuses it, and then disconnects everyone
 * who has the file open, so it must not be sent.
 */
export const hasTooManyTrackedChanges = (
  changes: RangesTracker['changes'],
  ops: TextOperation[],
  userId: string | null
) => {
  if (changes.length + ops.length <= MAX_TRACKED_CHANGES) {
    return false
  }
  // neighbouring changes of one person become one, so count them exactly
  const tracker = new RangesTracker(structuredClone(changes), [])
  tracker.track_changes = true
  tracker.applyOps(ops, { user_id: userId })
  return tracker.changes.length > MAX_TRACKED_CHANGES
}
