import getMeta from '@/utils/meta'
import { location } from '@/shared/components/location'

// Imported by the pages that show somebody's data, and by the login page. A
// page that is open in another window or tab goes to the login page as soon as
// the person has logged out. The editor has its own way (connection-manager.ts).
const CHECK_AGAIN_MS = 5000

export function watchLogin(channel: BroadcastChannel | null) {
  const userId = getMeta('ol-user_id')

  if (!userId) {
    // The page that comes after a logout tells the others
    if (window.location.pathname === '/login')
      channel?.postMessage('login page')
    return
  }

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
      // Without `signed_out` the login page can sign in again by itself
      location.replace('/login?signed_out=1')
    } else if (response.ok && id !== userId) {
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

watchLogin(
  'BroadcastChannel' in window ? new BroadcastChannel('login-watch') : null
)
