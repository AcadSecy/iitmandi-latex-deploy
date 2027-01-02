import customLocalStorage from '@/infrastructure/local-storage'
import customSessionStorage from '@/infrastructure/session-storage'
import getMeta from '@/utils/meta'

export const OFFLINE_BACKUP_KEY_PREFIX = 'doc.offline-backup.'
export const OFFLINE_BACKUP_SIGN_OUT_KEY = 'doc.offline-backup-signout'
export const OFFLINE_BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000

function createSignOutMarker(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

export function getBackupUserId(): string {
  return getMeta('ol-user_id') || 'anonymous'
}

export function buildOfflineBackupKey(
  projectId: string,
  docId: string
): string {
  return `${OFFLINE_BACKUP_KEY_PREFIX}${getBackupUserId()}.${projectId}.${docId}`
}

function parseBackupKey(
  key: string
): { userId: string; projectId: string; docId: string } | null {
  if (!key.startsWith(OFFLINE_BACKUP_KEY_PREFIX)) {
    return null
  }
  const rest = key.slice(OFFLINE_BACKUP_KEY_PREFIX.length)
  const lastDot = rest.lastIndexOf('.')
  if (lastDot <= 0 || lastDot === rest.length - 1) {
    return null
  }
  const secondLastDot = rest.lastIndexOf('.', lastDot - 1)
  if (secondLastDot <= 0 || secondLastDot === lastDot - 1) {
    return null
  }
  return {
    userId: rest.slice(0, secondLastDot),
    projectId: rest.slice(secondLastDot + 1, lastDot),
    docId: rest.slice(lastDot + 1),
  }
}

export function isOfflineBackupExpired(
  updatedAt: unknown,
  now = Date.now()
): boolean {
  if (updatedAt === undefined) {
    return false
  }
  if (typeof updatedAt !== 'number' || !Number.isFinite(updatedAt)) {
    return true
  }
  return now - updatedAt > OFFLINE_BACKUP_MAX_AGE_MS
}

export function clearAllOfflineBackups(): void {
  customSessionStorage.removeByPrefix(OFFLINE_BACKUP_KEY_PREFIX)
}

export function removeOfflineBackupsForProject(projectId: string): void {
  if (!projectId) {
    return
  }
  const entries = customSessionStorage.getByPrefix(OFFLINE_BACKUP_KEY_PREFIX)
  if (!entries) {
    return
  }
  for (const key of Object.keys(entries)) {
    const parsed = parseBackupKey(key)
    if (parsed && parsed.projectId === projectId) {
      customSessionStorage.removeItem(key)
    }
  }
}

export function markOfflineBackupsSignedOut(): void {
  clearAllOfflineBackups()
  const marker = createSignOutMarker()
  customLocalStorage.setItem(OFFLINE_BACKUP_SIGN_OUT_KEY, marker)
  customSessionStorage.setItem(OFFLINE_BACKUP_SIGN_OUT_KEY, marker)
}

// Returns true when a sign-out invalidated this tab's backups (or session).
export function syncOfflineBackupSignOutMarker(): boolean {
  const localMarker = customLocalStorage.getItem(OFFLINE_BACKUP_SIGN_OUT_KEY)
  if (typeof localMarker !== 'string' || !localMarker) {
    return false
  }
  const tabMarker = customSessionStorage.getItem(OFFLINE_BACKUP_SIGN_OUT_KEY)
  if (localMarker === tabMarker) {
    return false
  }
  const existing = customSessionStorage.getByPrefix(OFFLINE_BACKUP_KEY_PREFIX)
  const hadBackups = existing !== null && Object.keys(existing).length > 0
  clearAllOfflineBackups()
  customSessionStorage.setItem(OFFLINE_BACKUP_SIGN_OUT_KEY, localMarker)
  return hadBackups || (typeof tabMarker === 'string' && tabMarker.length > 0)
}

export function clearForeignOfflineBackups(
  currentUserId = getBackupUserId()
): void {
  const entries = customSessionStorage.getByPrefix(OFFLINE_BACKUP_KEY_PREFIX)
  if (!entries) {
    return
  }
  for (const key of Object.keys(entries)) {
    const parsed = parseBackupKey(key)
    if (!parsed || parsed.userId !== currentUserId) {
      customSessionStorage.removeItem(key)
    }
  }
}

export function clearExpiredOfflineBackups(now = Date.now()): void {
  const entries = customSessionStorage.getByPrefix(OFFLINE_BACKUP_KEY_PREFIX)
  if (!entries) {
    return
  }
  for (const [key, rawValue] of Object.entries(entries)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(rawValue)
    } catch {
      customSessionStorage.removeItem(key)
      continue
    }
    if (typeof parsed === 'string') {
      continue
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      customSessionStorage.removeItem(key)
      continue
    }
    const updatedAt = (parsed as { updatedAt?: unknown }).updatedAt
    if (isOfflineBackupExpired(updatedAt, now)) {
      customSessionStorage.removeItem(key)
    }
  }
}

export function sweepOfflineBackups(now = Date.now()): boolean {
  const signedOut = syncOfflineBackupSignOutMarker()
  clearForeignOfflineBackups()
  clearExpiredOfflineBackups(now)
  return signedOut
}

export function hasOfflineBackupForProject(projectId: string): boolean {
  if (!projectId) {
    return false
  }
  sweepOfflineBackups()
  const currentUserId = getBackupUserId()
  const entries = customSessionStorage.getByPrefix(OFFLINE_BACKUP_KEY_PREFIX)
  if (!entries) {
    return false
  }
  return Object.keys(entries).some(key => {
    const parsed = parseBackupKey(key)
    return (
      parsed !== null &&
      parsed.userId === currentUserId &&
      parsed.projectId === projectId
    )
  })
}

export function listenForOfflineBackupSignOut(
  onSignedOut: () => void
): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.storageArea && event.storageArea !== window.localStorage) {
      return
    }
    if (event.key !== OFFLINE_BACKUP_SIGN_OUT_KEY || event.newValue === null) {
      return
    }
    let marker: unknown
    try {
      marker = JSON.parse(event.newValue)
    } catch {
      return
    }
    if (typeof marker !== 'string' || !marker) {
      return
    }
    clearAllOfflineBackups()
    customSessionStorage.setItem(OFFLINE_BACKUP_SIGN_OUT_KEY, marker)
    onSignedOut()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    window.removeEventListener('storage', onStorage)
  }
}
