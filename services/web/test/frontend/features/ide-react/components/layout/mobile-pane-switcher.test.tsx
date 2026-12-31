import { fireEvent, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import MobilePaneSwitcher from '../../../../../../frontend/js/features/ide-react/components/layout/mobile-pane-switcher'
import { ChatContext } from '../../../../../../frontend/js/features/chat/context/chat-context'
import { DetachCompileContext } from '../../../../../../frontend/js/shared/context/detach-compile-context'

function renderSwitcher(
  pane: 'files' | 'code' | 'pdf',
  compileOverrides: Record<string, unknown> = {},
  onSelect = sinon.stub()
) {
  const startCompile = sinon.stub()
  const stopCompile = sinon.stub()
  const setShowLogs = sinon.stub()
  const compileContext = {
    compiling: false,
    error: undefined,
    hasChanges: false,
    isNetworkStalled: false,
    logEntries: { errors: [], warnings: [] },
    setShowLogs,
    startCompile,
    stopCompile,
    stoppedOnFirstError: false,
    ...compileOverrides,
  }
  const result = render(
    <DetachCompileContext.Provider value={compileContext as any}>
      <MobilePaneSwitcher pane={pane} onSelect={onSelect} />
    </DetachCompileContext.Provider>
  )
  return { ...result, startCompile, stopCompile, setShowLogs, onSelect }
}

describe('<MobilePaneSwitcher />', function () {
  it('shows a Recompile button in the Code tab that starts a compile', function () {
    const { startCompile } = renderSwitcher('code')

    const button = screen.getByRole('button', { name: 'Recompile' })
    expect(button.hasAttribute('aria-pressed')).to.equal(false)

    fireEvent.click(button)
    expect(startCompile.calledOnce).to.equal(true)
  })

  it('shows that a compile is running and lets the user stop it', function () {
    const { stopCompile } = renderSwitcher('code', { compiling: true })

    const button = screen.getByRole('button', { name: 'Stop compilation' })
    expect(button.hasAttribute('aria-busy')).to.equal(false)
    expect((button as HTMLButtonElement).disabled).to.equal(false)
    expect(screen.getByRole('status').textContent).to.include('Compiling')

    fireEvent.click(button)
    expect(stopCompile.calledOnce).to.equal(true)
  })

  it('keeps keyboard focus on the compile/stop button when a compile starts and finishes', function () {
    const baseContext = {
      compiling: false,
      error: undefined,
      hasChanges: false,
      isNetworkStalled: false,
      logEntries: { errors: [], warnings: [] },
      setShowLogs: sinon.stub(),
      startCompile: sinon.stub(),
      stopCompile: sinon.stub(),
      stoppedOnFirstError: false,
    }
    const { rerender } = render(
      <DetachCompileContext.Provider value={baseContext as any}>
        <MobilePaneSwitcher pane="code" onSelect={sinon.stub()} />
      </DetachCompileContext.Provider>
    )

    const recompileButton = screen.getByRole('button', { name: 'Recompile' })
    recompileButton.focus()
    expect(document.activeElement).to.equal(recompileButton)

    rerender(
      <DetachCompileContext.Provider
        value={{ ...baseContext, compiling: true } as any}
      >
        <MobilePaneSwitcher pane="code" onSelect={sinon.stub()} />
      </DetachCompileContext.Provider>
    )
    const stopButton = screen.getByRole('button', { name: 'Stop compilation' })
    expect(document.activeElement).to.equal(stopButton)

    rerender(
      <DetachCompileContext.Provider
        value={{ ...baseContext, compiling: false } as any}
      >
        <MobilePaneSwitcher pane="code" onSelect={sinon.stub()} />
      </DetachCompileContext.Provider>
    )
    expect(document.activeElement).to.equal(
      screen.getByRole('button', { name: 'Recompile' })
    )
  })

  it('disables the compile button when the network is stalled', function () {
    renderSwitcher('code', { isNetworkStalled: true })

    const button = screen.getByRole('button', { name: 'Recompile' })
    expect((button as HTMLButtonElement).disabled).to.equal(true)
    expect(button.className).to.include('compile-button-network-stalled')
  })

  it('alerts the user in the Code tab after a failed compile and opens logs', function () {
    const { setShowLogs, onSelect } = renderSwitcher('code', {
      error: 'failure',
      logEntries: { errors: [], warnings: [] },
    })

    const alert = screen.getByRole('alert')
    expect(alert.textContent).to.include('Compile failed')

    fireEvent.click(screen.getByRole('button', { name: 'View logs' }))
    expect(setShowLogs.calledOnceWith(true)).to.equal(true)
    expect(onSelect.calledOnceWith('pdf')).to.equal(true)
    expect(screen.queryByRole('alert')).to.equal(null)
  })

  it('reports compile errors count even when status is success and supports dismiss', function () {
    renderSwitcher('code', {
      error: undefined,
      logEntries: {
        errors: [{ message: 'Undefined control sequence' }],
        warnings: [],
      },
    })

    const alert = screen.getByRole('alert')
    expect(alert.textContent).to.include('1')

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).to.equal(null)
  })

  it('does not show a failed compile alert when the user stopped compiling or while compiling', function () {
    const { unmount } = renderSwitcher('code', {
      error: 'terminated',
      logEntries: { errors: [{ message: 'old error' }], warnings: [] },
    })
    expect(screen.queryByRole('alert')).to.equal(null)
    unmount()

    renderSwitcher('code', { compiling: true, error: 'failure' })
    expect(screen.queryByRole('alert')).to.equal(null)
  })

  it('shows the alert again after retrying or when a different error occurs', function () {
    const baseContext = {
      compiling: false,
      error: 'failure',
      hasChanges: false,
      isNetworkStalled: false,
      logEntries: { errors: [], warnings: [] },
      setShowLogs: sinon.stub(),
      startCompile: sinon.stub(),
      stopCompile: sinon.stub(),
      stoppedOnFirstError: false,
    }
    const { rerender } = render(
      <DetachCompileContext.Provider value={baseContext as any}>
        <MobilePaneSwitcher pane="code" onSelect={sinon.stub()} />
      </DetachCompileContext.Provider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).to.equal(null)

    rerender(
      <DetachCompileContext.Provider
        value={{ ...baseContext, error: 'rate-limited' } as any}
      >
        <MobilePaneSwitcher pane="code" onSelect={sinon.stub()} />
      </DetachCompileContext.Provider>
    )
    expect(screen.getByRole('alert')).to.exist

    fireEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(screen.queryByRole('alert')).to.equal(null)

    rerender(
      <DetachCompileContext.Provider
        value={
          { ...baseContext, error: 'rate-limited', compiling: true } as any
        }
      >
        <MobilePaneSwitcher pane="code" onSelect={sinon.stub()} />
      </DetachCompileContext.Provider>
    )
    expect(screen.queryByRole('alert')).to.equal(null)

    rerender(
      <DetachCompileContext.Provider
        value={
          { ...baseContext, error: 'rate-limited', compiling: false } as any
        }
      >
        <MobilePaneSwitcher pane="code" onSelect={sinon.stub()} />
      </DetachCompileContext.Provider>
    )
    expect(screen.getByRole('alert')).to.exist
  })

  describe('when a compile has made a PDF', function () {
    const baseContext = {
      compiling: false,
      logEntries: { errors: [], warnings: [] },
      setShowLogs: sinon.stub(),
      startCompile: sinon.stub(),
      stopCompile: sinon.stub(),
      stoppedOnFirstError: false,
      pdfFile: { build: '1' },
    }

    function mount(onSelect = sinon.stub()) {
      const switcher = (pane: 'files' | 'code' | 'pdf', context: object) => (
        <DetachCompileContext.Provider
          value={{ ...baseContext, ...context } as any}
        >
          <MobilePaneSwitcher pane={pane} onSelect={onSelect} />
        </DetachCompileContext.Provider>
      )
      const { rerender } = render(switcher('code', {}))
      return (pane: 'files' | 'code' | 'pdf', context: object = {}) =>
        rerender(switcher(pane, context))
    }

    it('says so in the Code tab, once its log is read, and leads to it', function () {
      const onSelect = sinon.stub()
      const update = mount(onSelect)
      expect(screen.queryByText('Your PDF is ready.')).to.equal(null)

      update('code', { compiling: true })
      const pdfFile = { build: '2' }
      update('code', { pdfFile, logEntries: undefined })
      expect(screen.queryByText('Your PDF is ready.')).to.equal(null)

      update('code', { pdfFile })
      expect(screen.getByRole('status').textContent).to.include(
        'Your PDF is ready.'
      )
      const tab = screen.getByRole('button', { name: 'PDF' })
      expect(tab.className).to.include('mobile-pane-tab-ready')
      fireEvent.click(tab)
      expect(onSelect.calledOnceWith('pdf')).to.equal(true)

      update('pdf', { pdfFile })
      update('code', { pdfFile })
      expect(screen.queryByText('Your PDF is ready.')).to.equal(null)
    })

    it('goes away with the next compile', function () {
      const update = mount()
      update('code', { pdfFile: { build: '3' } })
      screen.getByText('Your PDF is ready.')
      update('code', { pdfFile: { build: '3' }, compiling: true })
      expect(screen.queryByText('Your PDF is ready.')).to.equal(null)
    })

    it('says nothing when there are errors or the PDF has only some pages', function () {
      const update = mount()
      update('code', {
        pdfFile: { build: '2' },
        logEntries: { errors: [{ message: 'x' }], warnings: [] },
      })
      screen.getByRole('alert')
      expect(screen.queryByText('Your PDF is ready.')).to.equal(null)

      update('code', { pdfFile: { build: '3', partial: 'terminated' } })
      expect(screen.queryByText('Your PDF is ready.')).to.equal(null)
    })

    it('keeps the ready and compiling status messages across Code and Files switches', function () {
      const update = mount()
      const pdfFile = { build: '2' }
      update('code', { pdfFile })
      expect(screen.getByRole('status').textContent).to.include(
        'Your PDF is ready.'
      )

      update('files', { pdfFile })
      expect(screen.getByRole('status').textContent).to.include(
        'Your PDF is ready.'
      )
      expect(
        screen.getByRole('button', { name: 'PDF' }).className
      ).to.not.include('mobile-pane-tab-ready')

      update('code', { pdfFile })
      expect(screen.getByRole('status').textContent).to.include(
        'Your PDF is ready.'
      )
      expect(screen.getByRole('button', { name: 'PDF' }).className).to.include(
        'mobile-pane-tab-ready'
      )

      update('pdf', { pdfFile })
      expect(screen.getByRole('status').textContent).to.not.include(
        'Your PDF is ready.'
      )

      update('code', { pdfFile, compiling: true })
      expect(screen.getByRole('status').textContent).to.include('Compiling')
      update('files', { pdfFile, compiling: true })
      expect(screen.getByRole('status').textContent).to.include('Compiling')
    })
  })

  it('hides the compile button on the Files and PDF tabs', function () {
    const { unmount } = renderSwitcher('files')
    expect(screen.queryByRole('button', { name: 'Recompile' })).to.equal(null)
    unmount()

    renderSwitcher('pdf')
    expect(screen.queryByRole('button', { name: 'Recompile' })).to.equal(null)
  })

  it('marks only the active pane tab with aria-pressed', function () {
    renderSwitcher('code')

    const group = screen.getByRole('group', { name: 'Layout options' })
    expect(group.querySelectorAll('[aria-pressed="true"]').length).to.equal(1)
    expect(
      screen.getByRole('button', { name: 'Code' }).getAttribute('aria-pressed')
    ).to.equal('true')
  })

  it('has a Chat tab with the number of unread messages where there is a chat', function () {
    const onSelect = sinon.stub()
    const switcher = (unreadMessageCount: number, showChat: boolean) => (
      <DetachCompileContext.Provider value={{} as any}>
        <ChatContext.Provider value={{ unreadMessageCount } as any}>
          <MobilePaneSwitcher
            pane="files"
            onSelect={onSelect}
            showChat={showChat}
          />
        </ChatContext.Provider>
      </DetachCompileContext.Provider>
    )
    const { rerender } = render(switcher(0, false))
    expect(screen.queryByRole('button', { name: /Chat/ })).to.equal(null)

    rerender(switcher(0, true))
    fireEvent.click(screen.getByRole('button', { name: 'Chat' }))
    expect(onSelect.calledOnceWith('chat')).to.equal(true)

    rerender(switcher(3, true))
    screen.getByRole('button', { name: 'Chat 3' })

    rerender(switcher(150, true))
    screen.getByRole('button', { name: 'Chat 99+' })
  })
})
