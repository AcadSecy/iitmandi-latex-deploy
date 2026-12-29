import { expect } from 'chai'
import { render, screen, fireEvent } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import SystemMessages from '@/shared/components/system-messages'

describe('<SystemMessages />', function () {
  beforeEach(function () {
    fetchMock.removeRoutes().clearHistory()
    localStorage.clear()
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    localStorage.clear()
  })

  it('renders non-dismissable system message', async function () {
    const data = {
      _id: 'protected',
      content: 'Random content',
    }
    fetchMock.get(/\/system\/messages/, [data])
    render(<SystemMessages />)

    await fetchMock.callHistory.flush(true)

    await screen.findByText(data.content)
    expect(screen.queryByRole('button', { name: /close/i })).to.be.null
  })

  it('is read out by a screen reader when it appears', async function () {
    fetchMock.get(/\/system\/messages/, [
      { _id: 'protected', content: 'The server restarts at 5' },
    ])
    render(<SystemMessages />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).to.equal('The server restarts at 5')
  })

  it('shows a new announcement on an open page within two minutes', async function () {
    const clock = sinon.useFakeTimers({ toFake: ['setInterval'] })
    try {
      fetchMock.getOnce(/\/system\/messages/, [])
      render(<SystemMessages />)
      await fetchMock.callHistory.flush(true)
      fetchMock.removeRoutes()
      fetchMock.get(/\/system\/messages/, [
        { _id: 'protected', content: 'The server restarts at 5' },
      ])
      clock.tick(2 * 60 * 1000)
      await screen.findByText('The server restarts at 5')
    } finally {
      clock.restore()
    }
  })

  it('renders and closes dismissable system message', async function () {
    const data = {
      _id: 1,
      content: 'Random content',
    }
    fetchMock.get(/\/system\/messages/, [data])
    render(<SystemMessages />)

    await fetchMock.callHistory.flush(true)

    await screen.findByText(data.content)
    const closeBtn = screen.getByRole('button', { name: /close/i })
    fireEvent.click(closeBtn)

    expect(screen.queryByText(data.content)).to.be.null

    const dismissed = localStorage.getItem(`systemMessage.hide.${data._id}`)
    expect(dismissed).to.equal('true')
  })

  it('shows a new announcement after the previous one was dismissed', async function () {
    fetchMock.getOnce(/\/system\/messages/, [
      { _id: 'msg-1', content: 'Old notice' },
    ])
    const clock = sinon.useFakeTimers({ toFake: ['setInterval'] })
    try {
      render(<SystemMessages />)
      await fetchMock.callHistory.flush(true)
      await screen.findByText('Old notice')

      fireEvent.click(screen.getByRole('button', { name: /close/i }))
      expect(screen.queryByText('Old notice')).to.be.null

      fetchMock.removeRoutes()
      fetchMock.get(/\/system\/messages/, [
        { _id: 'msg-2', content: 'Restarting in 5 minutes' },
      ])
      clock.tick(2 * 60 * 1000)
      await fetchMock.callHistory.flush(true)
      await screen.findByText('Restarting in 5 minutes')
    } finally {
      clock.restore()
    }
  })

  it('renders and closes translation message', async function () {
    const data = {
      url: '/dev/null',
      lngName: 'German',
      imgUrl: 'https://flagcdn.com/w40/de.png',
    }
    const currentUrl = '/project'
    fetchMock.get(/\/system\/messages/, [])
    window.metaAttributesCache.set('ol-suggestedLanguage', data)
    window.metaAttributesCache.set('ol-currentUrl', currentUrl)
    render(<SystemMessages />)

    await fetchMock.callHistory.flush(true)

    const link = screen.getByRole('link', { name: /click here/i })
    expect(link.getAttribute('href')).to.equal(`${data.url}${currentUrl}`)

    const flag = screen.getByRole('img', { hidden: true })
    expect(flag.getAttribute('src')).to.equal(data.imgUrl)

    const closeBtn = screen.getByRole('button', { name: /close/i })
    fireEvent.click(closeBtn)

    expect(
      screen.queryByRole('link', {
        name: `Click here to use Overleaf in ${data.lngName}`,
      })
    ).to.be.null
    expect(screen.queryByRole('img')).to.be.null

    const dismissed = localStorage.getItem('hide-i18n-notification')
    expect(dismissed).to.equal('true')
  })
})
