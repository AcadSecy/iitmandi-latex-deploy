import { act, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import {
  Loading,
  LoadingUI,
} from '../../../../../frontend/js/features/ide-react/components/loading'
import { LoadingError } from '../../../../../frontend/js/features/ide-react/components/loading-error'
import { ConnectionContext } from '../../../../../frontend/js/features/ide-react/context/connection-context'
import { IdeReactContext } from '../../../../../frontend/js/features/ide-react/context/ide-react-context'
import * as useWaitForI18nModule from '../../../../../frontend/js/shared/hooks/use-wait-for-i18n'
import * as useThemedPageModule from '../../../../../frontend/js/shared/hooks/use-themed-page'
import { location } from '../../../../../frontend/js/shared/components/location'
import type { ConnectionError } from '../../../../../frontend/js/features/ide-react/connection/types/connection-state'

const LOADING_META_KEYS = [
  'ol-loadingText',
  'ol-translationIoNotLoaded',
  'ol-translationLoadErrorMessage',
  'ol-translationMaintenance',
  'ol-translationNotLoggedIn',
  'ol-translationProjectDeleted',
  'ol-translationProtocolChanged',
  'ol-translationRateLimited',
  'ol-translationStillConnecting',
  'ol-translationTryAgain',
  'ol-translationUnableToConnect',
  'ol-translationUnableToJoin',
] as const

function renderLoading({
  error = '',
  isConnected = false,
  projectJoined = false,
  i18n = { isReady: false, error: undefined as Error | undefined },
  tryReconnectNow = sinon.stub(),
  setLoaded = sinon.stub(),
}: {
  error?: ConnectionError | ''
  isConnected?: boolean
  projectJoined?: boolean
  i18n?: { isReady: boolean; error: Error | undefined }
  tryReconnectNow?: sinon.SinonStub
  setLoaded?: sinon.SinonStub
} = {}) {
  sinon.stub(useWaitForI18nModule, 'default').returns(i18n)
  sinon.stub(useThemedPageModule, 'default')

  return {
    tryReconnectNow,
    setLoaded,
    ...render(
      <ConnectionContext.Provider
        value={
          {
            connectionState: {
              readyState: isConnected ? WebSocket.OPEN : WebSocket.CONNECTING,
              forceDisconnected: false,
              inactiveDisconnect: false,
              reconnectAt: null,
              forcedDisconnectDelay: 0,
              lastConnectionAttempt: 0,
              error,
            },
            isConnected,
            tryReconnectNow,
          } as any
        }
      >
        <IdeReactContext.Provider value={{ projectJoined } as any}>
          <Loading setLoaded={setLoaded} />
        </IdeReactContext.Provider>
      </ConnectionContext.Provider>
    ),
  }
}

describe('<LoadingError /> and <LoadingUI />', function () {
  afterEach(function () {
    sinon.restore()
    for (const key of LOADING_META_KEYS) {
      window.metaAttributesCache.delete(key)
    }
  })

  it('shows a message and reload button when unable to connect', function () {
    window.metaAttributesCache.set(
      'ol-translationUnableToConnect',
      'Could not open the live connection. Your network or browser may be blocking it.'
    )
    window.metaAttributesCache.set('ol-translationTryAgain', 'Try again')

    render(
      <LoadingUI progress={40} label="Loading" errorCode="unable-to-connect" />
    )

    screen.getByText(
      'Could not open the live connection. Your network or browser may be blocking it.'
    )
    expect(screen.queryByText('Loading')).to.not.exist
    screen.getByRole('button', { name: 'Try again' })
  })

  it('falls back to built-in copy when meta tags are missing', function () {
    render(
      <LoadingUI progress={40} label="Loading" errorCode="unable-to-connect" />
    )

    screen.getByText(/live connection/i)
    screen.getByText(/network or browser/i)
    screen.getByRole('button', { name: 'Try again' })
  })

  it('calls onRetry when Try again is clicked', function () {
    const onRetry = sinon.stub()
    render(<LoadingError errorCode="unable-to-connect" onRetry={onRetry} />)

    screen.getByRole('button', { name: 'Try again' }).click()

    expect(onRetry).to.have.been.calledOnce
  })

  it('notes unsaved changes when a deleted project has a backup in this tab', function () {
    window.metaAttributesCache.set('ol-project_id', 'proj-del')
    window.metaAttributesCache.set('ol-user_id', 'user-1')
    window.sessionStorage.clear()
    try {
      render(<LoadingError errorCode="project-deleted" />)
      expect(
        screen.queryByText(/still waiting to sync have not been saved/)
      ).to.equal(null)

      window.sessionStorage.setItem(
        'doc.offline-backup.user-1.proj-del.doc-1',
        JSON.stringify({
          docId: 'doc-1',
          projectId: 'proj-del',
          version: 1,
          snapshot: 'text',
          inflightOp: null,
          pendingOp: [{ i: 'x', p: 0 }],
          trackChanges: false,
          updatedAt: Date.now(),
          inflightSubmittedIds: [],
        })
      )
      render(<LoadingError errorCode="project-deleted" />)
      screen.getByText(/still waiting to sync have not been saved/)
    } finally {
      window.sessionStorage.clear()
      window.metaAttributesCache.delete('ol-project_id')
      window.metaAttributesCache.delete('ol-user_id')
    }
  })

  it('shows a fallback message for every connection-manager error code and i18n-error', function () {
    const codes: Array<{
      code: ConnectionError | 'i18n-error'
      hasRetry: boolean
    }> = [
      { code: 'io-not-loaded', hasRetry: true },
      { code: 'unable-to-connect', hasRetry: true },
      { code: 'unable-to-join', hasRetry: true },
      { code: 'rate-limited', hasRetry: false },
      { code: 'not-logged-in', hasRetry: true },
      { code: 'project-deleted', hasRetry: false },
      { code: 'maintenance', hasRetry: true },
      { code: 'protocol-changed', hasRetry: true },
      { code: 'i18n-error', hasRetry: true },
    ]

    for (const { code, hasRetry } of codes) {
      const { unmount } = render(
        <LoadingUI progress={40} label="Loading" errorCode={code} />
      )

      const alert = screen.getByRole('alert')
      expect(alert.textContent?.trim(), code).to.not.equal('')
      expect(screen.queryByText('Loading'), code).to.not.exist
      if (hasRetry) {
        screen.getByRole('button', { name: 'Try again' })
      } else {
        expect(screen.queryByRole('button', { name: 'Try again' }), code).to.not
          .exist
      }
      unmount()
    }
  })

  it('keeps the loading label when an error code has no message', function () {
    render(<LoadingUI progress={40} label="Loading" errorCode="out-of-sync" />)

    screen.getByText('Loading')
  })

  it('renders nothing when there is no error code', function () {
    const { container } = render(<LoadingError errorCode="" />)

    expect(container.innerHTML).to.equal('')
  })

  it('shows the i18n error when connectionState.error is an empty string', function () {
    window.metaAttributesCache.set('ol-loadingText', 'Loading')
    window.metaAttributesCache.set(
      'ol-translationLoadErrorMessage',
      'Could not load translations'
    )

    renderLoading({
      error: '',
      i18n: { isReady: false, error: new Error('boom') },
    })

    screen.getByRole('alert')
    screen.getByText('Could not load translations')
    expect(screen.queryByText('Loading')).to.not.exist
    screen.getByRole('button', { name: 'Try again' })
  })

  it('shows Still trying to connect after 15 seconds while waiting to join', function () {
    const clock = sinon.useFakeTimers()
    try {
      window.metaAttributesCache.set('ol-loadingText', 'Loading')
      window.metaAttributesCache.set(
        'ol-translationStillConnecting',
        'Still trying to connect'
      )

      const { rerender } = renderLoading({
        isConnected: false,
        projectJoined: false,
      })

      screen.getByText('Loading')
      expect(screen.queryByText('Still trying to connect')).to.not.exist

      act(() => {
        clock.tick(14_999)
      })
      expect(screen.queryByText('Still trying to connect')).to.not.exist

      act(() => {
        clock.tick(1)
      })
      screen.getByText('Still trying to connect')

      rerender(
        <ConnectionContext.Provider
          value={
            {
              connectionState: {
                readyState: WebSocket.OPEN,
                forceDisconnected: false,
                inactiveDisconnect: false,
                reconnectAt: null,
                forcedDisconnectDelay: 0,
                lastConnectionAttempt: 0,
                error: '',
              },
              isConnected: true,
              tryReconnectNow: sinon.stub(),
            } as any
          }
        >
          <IdeReactContext.Provider value={{ projectJoined: true } as any}>
            <Loading setLoaded={sinon.stub()} />
          </IdeReactContext.Provider>
        </ConnectionContext.Provider>
      )

      screen.getByText('Loading')
      expect(screen.queryByText('Still trying to connect')).to.not.exist
    } finally {
      clock.restore()
    }
  })

  it('calls tryReconnectNow when retrying unable-to-connect without i18n error', function () {
    const { tryReconnectNow } = renderLoading({ error: 'unable-to-connect' })

    screen.getByRole('button', { name: 'Try again' }).click()

    expect(tryReconnectNow).to.have.been.calledOnce
  })

  it('reloads instead of only reconnecting when unable-to-connect happens alongside an i18n error', function () {
    const reload = sinon.stub(location, 'reload')
    const { tryReconnectNow } = renderLoading({
      error: 'unable-to-connect',
      i18n: { isReady: false, error: new Error('boom') },
    })

    screen.getByRole('button', { name: 'Try again' }).click()

    expect(tryReconnectNow).to.not.have.been.called
    expect(reload).to.have.been.calledOnce
    reload.restore()
  })
})
