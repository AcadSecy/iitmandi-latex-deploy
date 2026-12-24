import { useState } from 'react'
import { useTranslation } from 'react-i18next'

// MAX_MESSAGE_LENGTH of the chat service
const MAX_MESSAGE_LENGTH = 10 * 1024

type MessageInputProps = {
  resetUnreadMessages: () => void
  sendMessage: (message: string) => void
  unsentMessage?: string
}

function MessageInput({
  resetUnreadMessages,
  sendMessage,
  unsentMessage,
}: MessageInputProps) {
  const { t } = useTranslation()
  // Number of characters of a message that is too long to send
  const [excessLength, setExcessLength] = useState<number>()

  function handleKeyDown(event: React.KeyboardEvent) {
    const selectingCharacter = event.nativeEvent.isComposing
    if (event.key === 'Enter' && !selectingCharacter) {
      event.preventDefault()
      const target = event.target as HTMLTextAreaElement
      if (target.value.length > MAX_MESSAGE_LENGTH) {
        setExcessLength(target.value.length)
        return
      }
      sendMessage(target.value)
      // wrap the form reset in setTimeout so input sources have time to finish
      // https://github.com/overleaf/internal/pull/9206
      window.setTimeout(() => {
        target.blur()
        // so that the reset does not bring back an unsent message
        target.defaultValue = ''
        target.closest('form')?.reset()
        target.focus()
      }, 0)
    }
  }

  return (
    <form className="new-message">
      {excessLength !== undefined && (
        <div id="chat-input-error" className="new-message-error" role="alert">
          {t('chat_message_too_long', {
            length: excessLength,
            max: MAX_MESSAGE_LENGTH,
          })}
        </div>
      )}
      <label htmlFor="chat-input" className="visually-hidden">
        {`${t('your_message_to_collaborators')}…`}
      </label>
      <textarea
        id="chat-input"
        placeholder={`${t('your_message_to_collaborators')}…`}
        defaultValue={unsentMessage}
        aria-invalid={excessLength !== undefined}
        aria-describedby={
          excessLength === undefined ? undefined : 'chat-input-error'
        }
        onChange={() => setExcessLength(undefined)}
        onKeyDown={handleKeyDown}
        onClick={resetUnreadMessages}
      />
    </form>
  )
}

export default MessageInput
