import customSessionStorage from '@/infrastructure/session-storage'

const TAB_KEY = 'doc.offline-backup-tab'
// A page that is being reloaded can keep its lock for a moment.
const WAIT_FOR_LOCK_MS = 3000

let settling: Promise<void> | null = null
let settled = false

/**
 * A duplicated tab starts with a copy of the first tab's sessionStorage, and so
 * with its backups. The first tab still sends those edits, so sending them from
 * the copy as well would put the same text into the document twice. Every editor
 * page therefore holds a lock named after its tab: while another page has the
 * lock, the backups found here are copies and are removed.
 */
export function settleBackupOwner(
  prefix: string,
  locks: LockManager | undefined = navigator.locks
): Promise<void> {
  if (!locks) settled = true
  settling ??= settle(prefix, locks).finally(() => {
    settled = true
  })
  return settling
}

export function isBackupOwnerSettled() {
  return settled
}

export function resetBackupOwner() {
  settling = null
  settled = false
}

async function settle(prefix: string, locks: LockManager | undefined) {
  if (!locks) return
  const tab: unknown = customSessionStorage.getItem(TAB_KEY)
  const found = customSessionStorage.getByPrefix(prefix) ?? {}
  if (typeof tab === 'string' && (await hold(locks, tab))) return

  if (typeof tab === 'string') {
    for (const [key, value] of Object.entries(found)) {
      // This page can have stored a backup of its own in the meantime.
      if (customSessionStorage.getByPrefix(key)?.[key] === value) {
        customSessionStorage.removeItem(key)
      }
    }
  }
  const own = crypto.randomUUID()
  customSessionStorage.setItem(TAB_KEY, own)
  await hold(locks, own)
}

// Resolves once it is known whether this page has the lock, and then keeps the
// lock until the page is gone. A browser that refuses locks changes nothing.
function hold(locks: LockManager, tab: string): Promise<boolean> {
  return new Promise(resolve => {
    const controller = new AbortController()
    const timer = window.setTimeout(() => controller.abort(), WAIT_FOR_LOCK_MS)
    locks
      .request(`${TAB_KEY}.${tab}`, { signal: controller.signal }, () => {
        window.clearTimeout(timer)
        resolve(true)
        return new Promise<void>(() => {})
      })
      .catch(() => {
        window.clearTimeout(timer)
        resolve(!controller.signal.aborted)
      })
  })
}
