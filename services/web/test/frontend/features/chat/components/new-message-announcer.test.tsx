import { expect } from 'chai'
import { render, screen } from '@testing-library/react'
import NewMessageAnnouncer from '@/features/chat/components/new-message-announcer'
import type { Message } from '@/features/chat/context/chat-context'
import { User, UserId } from '@ol-types/user'

describe('<NewMessageAnnouncer />', function () {
  const asha: User = {
    id: 'asha' as UserId,
    first_name: 'Asha',
    email: 'asha@example.com',
  }
  const me: User = { id: 'me' as UserId, email: 'me@example.com' }

  const message = (id: string, user = asha): Message => ({
    id,
    content: `text ${id}`,
    timestamp: 1,
    user,
  })
  const announcer = (messages: Message[], isLoaded = true) => (
    <NewMessageAnnouncer messages={messages} isLoaded={isLoaded} userId="me" />
  )
  const said = () => screen.getByRole('status').textContent

  it('says who wrote what while the chat is open', function () {
    const { rerender } = render(announcer([message('1')]))
    expect(said()).to.equal('')

    rerender(announcer([message('1'), message('2')]))
    expect(said()).to.equal('Asha: text 2')
  })

  it('is quiet about messages from before', function () {
    const { rerender } = render(announcer([], false))
    rerender(announcer([message('1')]))
    expect(said()).to.equal('')

    // scrolling up loads older ones
    rerender(announcer([message('0'), message('1')]))
    expect(said()).to.equal('')
  })

  it('is quiet about own messages and when the latest one is deleted', function () {
    const { rerender } = render(announcer([message('1')]))
    rerender(announcer([message('1'), message('2', me)]))
    expect(said()).to.equal('')

    rerender(announcer([message('1')]))
    expect(said()).to.equal('')
  })
})
