import Notification from '@/shared/components/notification'
import { useUserListContext } from '../context/user-list-context'

// What an action left undone, shown until it is closed: the row that started
// the action, and its window, may be gone from the list by then
export default function UserListNotices() {
  const { notices, clearNotices } = useUserListContext()
  if (notices.length === 0) return null
  return (
    <div className="notification-list mb-3">
      <Notification
        key={notices.length}
        type="warning"
        ariaLive="polite"
        isDismissible
        onDismiss={clearNotices}
        content={notices.map((notice, i) => (
          <div key={i}>{notice}</div>
        ))}
      />
    </div>
  )
}
