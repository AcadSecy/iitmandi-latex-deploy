import getMeta from '@/utils/meta'
import { location } from '@/shared/components/location'
import {
  clearAllOfflineBackups,
  listenForOfflineBackupSignOut,
  markOfflineBackupsSignedOut,
  sweepOfflineBackups,
} from '@/infrastructure/offline-backup-storage'

// Imported by the pages that show somebody's data, and by the login page. A
// page that is open in another window or tab goes to the login page as soon as
// the person has logged out. The editor has its own way (connection-manager.ts).
const CHECK_AGAIN_MS = 5000

function isLogoutForm(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLFormElement)) {
    return false
  }
  const action = target.getAttribute('action')
  if (!action) {
    return false
  }
  try {
    return new URL(action, window.location.origin).pathname === '/logout'
  } catch {
    return false
  }
}

export function watchLogin(channel: BroadcastChannel | null) {
  const userId = getMeta('ol-user_id')

  if (!userId) {
    // The page that comes after a logout tells the others
    if (window.location.pathname === '/login') {
      markOfflineBackupsSignedOut()
      channel?.postMessage('login page')
    } else {
      sweepOfflineBackups()
    }
    return
  }

  sweepOfflineBackups()

  let lastCheck = -Infinity
  // A message or a return to the page is only a reason to ask the server
  async function check() {
    lastCheck = performance.now()
    let response, id
    try {
      response = await fetch('/user/personal_info', {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      })
      if (response.ok) id = (await response.json()).id
    } catch {
      return // offline, or the login page of the network answered
    }
    if (response.status === 401) {
      markOfflineBackupsSignedOut()
      // Without `signed_out` the login page can sign in again by itself
      location.replace('/login?signed_out=1')
    } else if (response.ok && id !== userId) {
      clearAllOfflineBackups()
      location.reload() // another account logged in on this browser
    }
  }

  channel?.addEventListener('message', check)
  window.addEventListener('pageshow', event => {
    if (event.persisted) check() // the Back button after a logout
  })
  document.addEventListener('visibilitychange', () => {
    const due = performance.now() - lastCheck > CHECK_AGAIN_MS
    if (document.visibilityState === 'visible' && due) check()
  })
}

document.addEventListener(
  'submit',
  event => {
    if (isLogoutForm(event.target)) {
      markOfflineBackupsSignedOut()
    }
  },
  true
)
listenForOfflineBackupSignOut(() => {})

watchLogin(
  'BroadcastChannel' in window ? new BroadcastChannel('login-watch') : null
)
