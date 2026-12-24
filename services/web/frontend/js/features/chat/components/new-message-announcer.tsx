import { useEffect, useRef, useState } from 'react'
import type { Message } from '@/features/chat/context/chat-context'

type NewMessageAnnouncerProps = {
  messages: Message[]
  isLoaded: boolean
  userId?: string | null
}

/**
 * Tells people who use a screen reader what others write while the chat is
 * open. Messages from before, also those that load on scrolling up, are quiet.
 */
export default function NewMessageAnnouncer({
  messages,
  isLoaded,
  userId,
}: NewMessageAnnouncerProps) {
  const knownIds = useRef<Set<string> | null>(null)
  const [announcement, setAnnouncement] = useState('')

  useEffect(() => {
    if (!isLoaded) {
      return
    }
    const latest = messages[messages.length - 1]
    if (
      latest &&
      knownIds.current &&
      !knownIds.current.has(latest.id) &&
      !latest.deleted &&
      latest.user?.id !== userId
    ) {
      const name = latest.user?.first_name || latest.user?.email
      setAnnouncement(name ? `${name}: ${latest.content}` : latest.content)
    }
    knownIds.current = new Set(messages.map(({ id }) => id))
  }, [isLoaded, messages, userId])

  return (
    <div className="visually-hidden" role="status" translate="no">
      {announcement}
    </div>
  )
}
