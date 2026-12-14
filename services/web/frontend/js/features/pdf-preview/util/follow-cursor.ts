// Timing and decision rules for letting the PDF follow the editor cursor.
// Each follow is a SyncTeX request to the compile service, so the rules below
// keep the number of requests low: the cursor has to rest on a line for a
// while, the line has to differ from the last one followed, requests are
// spaced out, and nothing is sent while a compile runs or the PDF is not shown.

// How long the cursor has to rest on a line before the PDF follows it
export const FOLLOW_CURSOR_DELAY_MS = 1000

// The shortest time between two SyncTeX requests sent by following
export const FOLLOW_CURSOR_MIN_INTERVAL_MS = 1500

// How long to wait before looking again while a compile or a request runs
export const FOLLOW_CURSOR_RETRY_MS = 1000

export type FollowCursorTarget = {
  docId: string | null
  row: number
}

export type FollowCursorConditions = {
  enabled: boolean
  hasPdf: boolean
  pdfVisible: boolean
  canSync: boolean
  logsOpen: boolean
  compiling: boolean
  syncInFlight: boolean
}

export type FollowCursorDecision =
  | { action: 'sync' }
  | { action: 'skip' }
  | { action: 'retry'; delay: number }

export function isSameTarget(
  a: FollowCursorTarget | null,
  b: FollowCursorTarget | null
) {
  return a !== null && b !== null && a.docId === b.docId && a.row === b.row
}

export function decideFollowCursor({
  conditions,
  target,
  lastTarget,
  lastSyncAt,
  now,
}: {
  conditions: FollowCursorConditions
  target: FollowCursorTarget | null
  lastTarget: FollowCursorTarget | null
  lastSyncAt: number | null
  now: number
}): FollowCursorDecision {
  if (!conditions.enabled || !target || isSameTarget(target, lastTarget)) {
    return { action: 'skip' }
  }

  // the arrow closes the logs, so leave them alone while they are open
  if (!conditions.pdfVisible || !conditions.canSync || conditions.logsOpen) {
    return { action: 'skip' }
  }

  if (conditions.compiling || conditions.syncInFlight) {
    return { action: 'retry', delay: FOLLOW_CURSOR_RETRY_MS }
  }

  if (!conditions.hasPdf) {
    return { action: 'skip' }
  }

  if (lastSyncAt !== null) {
    const elapsed = Math.max(0, now - lastSyncAt)
    if (elapsed < FOLLOW_CURSOR_MIN_INTERVAL_MS) {
      return {
        action: 'retry',
        delay: FOLLOW_CURSOR_MIN_INTERVAL_MS - elapsed,
      }
    }
  }

  return { action: 'sync' }
}

export type CursorFollower = {
  cursorMoved: (target: FollowCursorTarget) => void
  stop: () => void
}

// Waits for the cursor to rest, then asks `sync` to move the PDF, at most
// once per line and never more often than the minimum interval.
export function createCursorFollower({
  getConditions,
  sync,
}: {
  getConditions: () => FollowCursorConditions
  sync: () => void
}): CursorFollower {
  let timer: ReturnType<typeof setTimeout> | null = null
  let target: FollowCursorTarget | null = null
  let lastTarget: FollowCursorTarget | null = null
  let lastSyncAt: number | null = null

  const clearTimer = () => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
  }

  const check = () => {
    timer = null
    const now = Date.now()
    const decision = decideFollowCursor({
      conditions: getConditions(),
      target,
      lastTarget,
      lastSyncAt,
      now,
    })

    if (decision.action === 'sync') {
      lastTarget = target
      lastSyncAt = now
      sync()
    } else if (decision.action === 'retry') {
      timer = setTimeout(check, decision.delay)
    }
  }

  return {
    cursorMoved(nextTarget) {
      clearTimer()
      if (!getConditions().enabled) {
        target = null
        return
      }
      target = nextTarget
      timer = setTimeout(check, FOLLOW_CURSOR_DELAY_MS)
    },
    // forget the pending and the last followed line; the time of the last
    // request is kept so that turning the switch off and on cannot skip
    // the minimum interval
    stop() {
      clearTimer()
      target = null
      lastTarget = null
    },
  }
}
