import { Message, ServerMessageEntry } from '../context/chat-context'

// MAX_MESSAGE_LENGTH of the chat service
export const MAX_MESSAGE_LENGTH = 10 * 1024

export function appendMessage(
  messageList: Message[],
  message: ServerMessageEntry,
  uniqueMessageIds: string[]
) {
  if (uniqueMessageIds.includes(message.id)) {
    return { messages: messageList, uniqueMessageIds }
  }

  uniqueMessageIds = uniqueMessageIds.slice(0)

  uniqueMessageIds.push(message.id)

  messageList = messageList.slice(0).concat({
    id: message.id,
    user: message.user,
    timestamp: message.timestamp,
    content: message.content,
    pending: message.pending,
    edited: Boolean(message.edited_at),
  })

  return { messages: messageList, uniqueMessageIds }
}

export function prependMessages(
  messageList: Message[],
  messages: ServerMessageEntry[],
  uniqueMessageIds: string[]
) {
  const listCopy = messageList.slice(0)

  uniqueMessageIds = uniqueMessageIds.slice(0)

  messages
    .slice(0)
    .reverse()
    .forEach(message => {
      if (uniqueMessageIds.includes(message.id)) {
        return
      }
      uniqueMessageIds.push(message.id)

      listCopy.unshift({
        id: message.id,
        user: message.user,
        timestamp: message.timestamp,
        content: message.content,
        edited: Boolean(message.edited_at),
      })
    })

  return { messages: listCopy, uniqueMessageIds }
}

/**
 * Put the latest messages of the server in the place of those that are loaded:
 * some may have been added, edited or deleted since.
 */
export function refreshMessages(
  messageList: Message[],
  latestMessages: ServerMessageEntry[],
  {
    isWholeChat,
    knownMessageIds,
    disconnectedAt,
    userId,
    deletedIds,
    editedContent,
  }: {
    isWholeChat: boolean
    // the messages that were loaded when the latest ones were asked for
    knownMessageIds: string[]
    disconnectedAt: number
    userId?: string | null
    // changes received while the latest messages were on the way
    deletedIds?: ReadonlySet<string>
    editedContent?: ReadonlyMap<string, string>
  }
) {
  const latestIds = new Set(latestMessages.map(message => message.id))
  const loadedIds = new Set(messageList.map(message => message.id))
  const knownIdSet = new Set(knownMessageIds)
  const sentMessages = messageList.filter(message => !message.pending)
  const isOwnMessage = (message: ServerMessageEntry) =>
    Boolean(userId) && message.user?.id === userId

  const isConnected =
    isWholeChat || sentMessages.some(message => latestIds.has(message.id))
  const olderMessages =
    isConnected && !isWholeChat
      ? sentMessages.filter(
          message => message.timestamp < latestMessages[0].timestamp
        )
      : []
  const olderIds = new Set(olderMessages.map(message => message.id))
  const newestLatestTimestamp = latestMessages.at(-1)?.timestamp
  // those that came in after the latest ones were asked for
  const newerMessages = sentMessages.filter(
    message =>
      !latestIds.has(message.id) &&
      !olderIds.has(message.id) &&
      !knownIdSet.has(message.id) &&
      (newestLatestTimestamp === undefined ||
        message.timestamp >= newestLatestTimestamp)
  )

  // A message of one's own that did arrive, although the answer to it was lost
  const arrivedMessages = latestMessages.filter(
    message => isOwnMessage(message) && !loadedIds.has(message.id)
  )
  const pendingMessages = messageList.filter(message => {
    if (!message.pending) return false
    const index = arrivedMessages.findIndex(
      ({ content }) => content === message.content
    )
    if (index === -1) return true
    arrivedMessages.splice(index, 1)
    return false
  })

  // Messages already loaded when the refresh started, so a live message
  // arriving during the request cannot hide earlier missed messages
  const knownSentMessages = sentMessages.filter(message =>
    knownIdSet.has(message.id)
  )
  const lastSeenTimestamp =
    knownSentMessages[knownSentMessages.length - 1]?.timestamp ?? disconnectedAt
  const missedMessageCount = latestMessages.filter(
    message =>
      !isOwnMessage(message) &&
      !loadedIds.has(message.id) &&
      !deletedIds?.has(message.id) &&
      message.timestamp > lastSeenTimestamp
  ).length

  const messages = [
    ...olderMessages,
    ...latestMessages
      .filter(message => !deletedIds?.has(message.id))
      .map(message => {
        const edited = editedContent?.get(message.id)
        return {
          id: message.id,
          user: message.user,
          timestamp: message.timestamp,
          content: edited ?? message.content,
          edited: edited !== undefined || Boolean(message.edited_at),
        }
      }),
    ...newerMessages,
    ...pendingMessages,
  ]

  return {
    messages,
    uniqueMessageIds: messages.map(message => message.id),
    missedMessageCount,
    isConnected,
  }
}

export function confirmMessage(
  updatedMessage: Message,
  messageList: Message[]
) {
  // Find our message and change its ID from the temporary one we generated
  // on creation to the ID assigned to it by the server. This is so that the
  // message can be deleted later, for which we need the server ID.
  const ownMessageIndex = messageList.findIndex(
    message => message.pending && message.content === updatedMessage.content
  )
  if (ownMessageIndex === -1) {
    // The list was loaded again since, after the reply to it was lost. It did
    // arrive, so it belongs there.
    return appendMessage(
      messageList,
      updatedMessage,
      messageList.map(message => message.id)
    )
  }
  const messageWithOldId = messageList[ownMessageIndex]

  const newMessageList = [...messageList]
  newMessageList.splice(ownMessageIndex, 1, {
    ...messageWithOldId,
    pending: false,
    id: updatedMessage.id,
    user: updatedMessage.user,
    timestamp: updatedMessage.timestamp,
    content: updatedMessage.content,
  })

  return {
    messages: newMessageList,
    uniqueMessageIds: Array.from(
      new Set(newMessageList.map(message => message.id))
    ),
  }
}

export function deleteMessage(messageId: string, messageList: Message[]) {
  const messageIndex = messageList.findIndex(
    message => message.id === messageId
  )
  // The list holds the latest messages only, and none before the chat is
  // opened, while others can delete or edit any of theirs
  if (messageIndex === -1) {
    return { messages: messageList }
  }

  const newMessageList = [...messageList]
  const message = newMessageList[messageIndex]
  newMessageList.splice(messageIndex, 1, {
    ...message,
    deleted: true,
  })

  return {
    messages: newMessageList,
  }
}

export function editMessage(
  messageId: string,
  content: string,
  messageList: Message[]
) {
  const messageIndex = messageList.findIndex(
    message => message.id === messageId
  )
  if (messageIndex === -1) {
    return { messages: messageList }
  }

  const newMessageList = [...messageList]
  const message = newMessageList[messageIndex]
  newMessageList.splice(messageIndex, 1, {
    ...message,
    content,
    edited: true,
  })

  return {
    messages: newMessageList,
  }
}
