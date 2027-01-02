import Module from 'node:module'
import { expect } from 'chai'
import sinon from 'sinon'
import { act, cleanup, screen } from '@testing-library/react'
import fetchMock from 'fetch-mock'
import { renderWithEditorContext } from '../../../helpers/render-with-context'
import { UserId } from '@ol-types/user'

function loadFresh(specifier: string) {
  const resolved = require.resolve(specifier)
  const previous = require.cache[resolved]
  delete require.cache[resolved]
  return {
    exports: require(resolved),
    restore() {
      if (previous) {
        require.cache[resolved] = previous
      } else {
        delete require.cache[resolved]
      }
    },
  }
}

describe('<ChatPane /> missing chunk', function () {
  const user = {
    id: 'fake_user' as UserId,
    first_name: 'fake_user_first_name',
    email: 'fake@example.com',
  }

  beforeEach(function () {
    window.metaAttributesCache.set('ol-user', user)
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    fetchMock.get(/messages/, [])
  })

  afterEach(function () {
    cleanup()
    fetchMock.removeRoutes().clearHistory()
    sinon.restore()
  })

  it('asks the user to refresh when the message-list chunk is missing', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const consoleError = sinon.stub(console, 'error')
    const originalLoad = (Module as any)._load
    sinon.stub(Module as any, '_load').callsFake(function (
      this: unknown,
      ...args: unknown[]
    ) {
      const [request, parent, isMain] = args
      // only the import on demand of the pane itself
      if (
        request === './message-list' &&
        (parent as NodeModule).filename.includes('chat-pane')
      ) {
        const err = new Error('Loading chunk message-list failed.')
        err.name = 'ChunkLoadError'
        throw err
      }
      return originalLoad.call(this, request, parent, isMain)
    })
    const fresh = loadFresh(
      '../../../../../frontend/js/features/chat/components/chat-pane'
    )
    const ChatPane = fresh.exports.default

    try {
      renderWithEditorContext(<ChatPane />, { user })

      const flush = () => new Promise<void>(resolve => setImmediate(resolve))
      for (const ms of [1000, 2000, 4000, 8000, 8000, 8000]) {
        await act(async () => {
          await flush()
          clock.tick(ms)
          await flush()
        })
      }
      for (let i = 0; i < 5; i++) {
        await act(async () => {
          await flush()
        })
      }

      expect(screen.getByText('Please refresh the page to continue.')).to.exist
      expect(screen.getByRole('button', { name: 'Refresh' })).to.exist
    } finally {
      cleanup()
      clock.restore()
      fresh.restore()
      consoleError.restore()
    }
  })
})
