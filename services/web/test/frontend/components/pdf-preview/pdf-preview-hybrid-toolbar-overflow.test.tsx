import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import PdfToolbarOverflowMenu from '../../../../frontend/js/features/pdf-preview/components/pdf-toolbar-overflow-menu'
import PdfPreviewHybridToolbar from '../../../../frontend/js/features/pdf-preview/components/pdf-preview-hybrid-toolbar'
import PdfViewerControlsToolbar from '../../../../frontend/js/features/pdf-preview/components/pdf-viewer-controls-toolbar'
import { DetachCompileContext } from '../../../../frontend/js/shared/context/detach-compile-context'
import { ProjectContext } from '../../../../frontend/js/shared/context/project-context'
import { LayoutContext } from '../../../../frontend/js/shared/context/layout-context'
import { UserContext } from '../../../../frontend/js/shared/context/user-context'
import { SplitTestContext } from '../../../../frontend/js/shared/context/split-test-context'
import { CommandRegistryProvider } from '../../../../frontend/js/features/ide-react/context/command-registry-context'
import { FileTreePathContext } from '../../../../frontend/js/features/file-tree/contexts/file-tree-path'
import { EditorOpenDocContext } from '../../../../frontend/js/features/ide-react/context/editor-open-doc-context'
import {
  PdfPreviewProvider,
  PdfViewerControlsOverflowState,
  usePdfToolbarContext,
} from '../../../../frontend/js/features/pdf-preview/components/pdf-preview-provider'
import { useEffect } from 'react'

function SeedViewerControls({
  controls,
}: {
  controls: PdfViewerControlsOverflowState
}) {
  const { setViewerControls } = usePdfToolbarContext()
  useEffect(() => {
    setViewerControls(controls)
    return () => setViewerControls(null)
  }, [controls, setViewerControls])
  return null
}

function renderOverflowMenu({
  mode = 'narrow',
  compileOverrides = {},
  viewerOverrides = {},
}: {
  mode?: 'compact' | 'narrow'
  compileOverrides?: Record<string, unknown>
  viewerOverrides?: Partial<PdfViewerControlsOverflowState>
} = {}) {
  const toggleLogs = sinon.stub()
  const toggleBookmarks = sinon.stub()
  const toggleDarkMode = sinon.stub()
  const setZoom = sinon.stub()
  const setPage = sinon.stub()
  const requestPresentationMode = sinon.stub()

  const controls: PdfViewerControlsOverflowState = {
    hasBookmarks: true,
    bookmarksOpen: false,
    bookmarksPanelId: 'bookmarks-panel-1',
    toggleBookmarks,
    canInvertColors: true,
    darkModePdf: false,
    toggleDarkMode,
    requestPresentationMode,
    setZoom,
    rawScale: 1,
    setPage,
    page: 1,
    totalPages: 4,
    ...viewerOverrides,
  }

  const compileContext = {
    error: undefined,
    logEntries: { errors: [{ message: 'err' }], warnings: [] },
    toggleLogs,
    showLogs: false,
    stoppedOnFirstError: false,
    pdfFile: { pdfUrl: '/doc.pdf', pdfDownloadUrl: '/download.pdf' },
    pdfDownloadUrl: '/download.pdf',
    ...compileOverrides,
  }

  const projectContext = {
    projectId: 'proj-1',
    project: { _id: 'proj-1' },
  }

  render(
    <ProjectContext.Provider value={projectContext as any}>
      <DetachCompileContext.Provider value={compileContext as any}>
        <PdfPreviewProvider>
          <SeedViewerControls controls={controls} />
          <PdfToolbarOverflowMenu mode={mode} />
        </PdfPreviewProvider>
      </DetachCompileContext.Provider>
    </ProjectContext.Provider>
  )

  return { toggleLogs, toggleBookmarks, toggleDarkMode, setZoom, setPage }
}

describe('<PdfToolbarOverflowMenu />', function () {
  it('exposes Logs with badge, Download, Outline, Invert colors, page and zoom controls in narrow mode', async function () {
    const { toggleLogs, toggleBookmarks, toggleDarkMode, setPage, setZoom } =
      renderOverflowMenu({ mode: 'narrow' })

    const trigger = screen.getByRole('button', { name: 'View options' })
    expect(trigger.textContent).to.include('1')

    fireEvent.click(trigger)

    const popover = await screen.findByRole('dialog', { name: 'View options' })
    expect(trigger.getAttribute('aria-controls')).to.equal(popover.id)
    const logsButton = screen.getByRole('button', {
      name: /Logs and output files/,
    })
    const downloadLink = screen.getByRole('link', { name: 'Download PDF' })
    expect(downloadLink.getAttribute('href')).to.equal('/download.pdf')
    const bookmarksButton = screen.getByRole('button', {
      name: 'Bookmarks',
    })
    const invertButton = screen.getByRole('button', {
      name: 'Invert PDF preview colors',
    })
    expect(invertButton.getAttribute('aria-pressed')).to.equal('false')
    screen.getByRole('button', { name: 'Next page' })
    screen.getByRole('button', { name: 'Zoom in' })
    screen.getByRole('button', { name: 'PDF zoom level' })

    fireEvent.click(invertButton)
    expect(toggleDarkMode.calledOnce).to.equal(true)

    fireEvent.click(screen.getByRole('button', { name: 'Next page' }))
    expect(setPage.calledOnceWith(2)).to.equal(true)

    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }))
    expect(setZoom.calledOnceWith('zoom-in')).to.equal(true)

    fireEvent.click(bookmarksButton)
    expect(toggleBookmarks.calledOnce).to.equal(true)

    // Reopen to test logs action closes the menu and calls toggleLogs
    fireEvent.click(trigger)
    fireEvent.click(
      await screen.findByRole('button', { name: /Logs and output files/ })
    )
    expect(toggleLogs.calledOnce).to.equal(true)
    expect(logsButton).to.exist
  })

  it('toggles closed when clicking the trigger button a second time', async function () {
    renderOverflowMenu({ mode: 'narrow' })

    const trigger = screen.getByRole('button', { name: 'View options' })
    fireEvent.click(trigger)
    await screen.findByRole('dialog', { name: 'View options' })

    fireEvent.click(trigger)
    await waitFor(() => {
      expect(trigger.getAttribute('aria-expanded')).to.equal('false')
      expect(screen.queryByRole('dialog', { name: 'View options' })).to.equal(
        null
      )
    })
  })

  it('moves focus into the popover on open and restores it to the trigger on Escape', async function () {
    renderOverflowMenu({ mode: 'narrow' })

    const trigger = screen.getByRole('button', { name: 'View options' })
    trigger.focus()
    fireEvent.click(trigger)

    const logsButton = await screen.findByRole('button', {
      name: /Logs and output files/,
    })
    await waitFor(() => {
      expect(document.activeElement).to.equal(logsButton)
    })

    fireEvent.keyDown(logsButton, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: 'View options' })).to.equal(
        null
      )
      expect(document.activeElement).to.equal(trigger)
    })
  })

  it('keeps the popover open when Escape closes a nested zoom dropdown', async function () {
    renderOverflowMenu({ mode: 'narrow' })

    const trigger = screen.getByRole('button', { name: 'View options' })
    fireEvent.click(trigger)

    const zoomToggle = await screen.findByRole('button', {
      name: 'PDF zoom level',
    })
    fireEvent.click(zoomToggle)
    await screen.findByRole('menuitem', { name: 'Zoom in' })

    fireEvent.keyDown(zoomToggle, { key: 'Escape' })
    expect(screen.getByRole('dialog', { name: 'View options' })).to.exist
  })

  it('shows the badge count even when warnings are missing from logEntries', async function () {
    renderOverflowMenu({
      mode: 'narrow',
      compileOverrides: {
        logEntries: { errors: [{ message: 'err' }, { message: 'err2' }] },
      },
    })

    const trigger = screen.getByRole('button', { name: 'View options' })
    expect(trigger.textContent).to.include('2')
    const describedBy = trigger.getAttribute('aria-describedby')
    expect(describedBy).to.be.a('string')
    expect(document.getElementById(describedBy!)?.textContent).to.include('2')
  })

  it('keeps Logs and output files enabled while logs are closed even on failure', async function () {
    renderOverflowMenu({
      mode: 'narrow',
      compileOverrides: {
        error: 'failure',
        pdfFile: undefined,
        showLogs: false,
      },
    })

    fireEvent.click(screen.getByRole('button', { name: 'View options' }))
    const logsButton = await screen.findByRole('button', {
      name: /Logs and output files/,
    })
    expect((logsButton as HTMLButtonElement).disabled).to.equal(false)
  })

  it('omits the zoom dropdown from the overflow menu in compact mode', async function () {
    renderOverflowMenu({ mode: 'compact' })

    fireEvent.click(screen.getByRole('button', { name: 'View options' }))

    await screen.findByRole('button', { name: /Logs and output files/ })
    expect(screen.queryByRole('button', { name: 'PDF zoom level' })).to.equal(
      null
    )
    screen.getByRole('button', { name: 'Zoom in' })
  })

  it('disables Download PDF when no PDF has been compiled yet', async function () {
    renderOverflowMenu({
      mode: 'narrow',
      compileOverrides: {
        pdfDownloadUrl: undefined,
        pdfFile: undefined,
        logEntries: undefined,
      },
    })

    fireEvent.click(screen.getByRole('button', { name: 'View options' }))

    const downloadButton = await screen.findByRole('button', {
      name: 'Download PDF',
    })
    expect((downloadButton as HTMLButtonElement).disabled).to.equal(true)
    expect(downloadButton.hasAttribute('href')).to.equal(false)
  })

  it('restores focus to the overflow trigger when closing open Bookmarks from the menu', async function () {
    const { toggleBookmarks } = renderOverflowMenu({
      mode: 'narrow',
      viewerOverrides: { bookmarksOpen: true },
    })

    const trigger = screen.getByRole('button', { name: 'View options' })
    fireEvent.click(trigger)
    fireEvent.click(await screen.findByRole('button', { name: 'Bookmarks' }))

    expect(toggleBookmarks.calledOnce).to.equal(true)
    await waitFor(() => {
      expect(document.activeElement).to.equal(trigger)
    })
  })

  it('clamps overflow popover maxHeight to the space below the trigger on short screens', async function () {
    const originalInnerHeight = Object.getOwnPropertyDescriptor(
      window,
      'innerHeight'
    )
    Object.defineProperty(window, 'innerHeight', {
      configurable: true,
      value: 360,
    })
    const originalGetRect = HTMLElement.prototype.getBoundingClientRect
    HTMLElement.prototype.getBoundingClientRect = function () {
      if (this.classList?.contains('pdf-toolbar-overflow-button')) {
        return {
          x: 240,
          y: 140,
          top: 140,
          left: 240,
          right: 284,
          bottom: 184,
          width: 44,
          height: 44,
          toJSON: () => ({}),
        } as DOMRect
      }
      return originalGetRect.call(this)
    }
    try {
      renderOverflowMenu({ mode: 'narrow' })
      fireEvent.click(screen.getByRole('button', { name: 'View options' }))
      const popover = await screen.findByRole('dialog', {
        name: 'View options',
      })
      await waitFor(() => {
        // Trigger bottom (184) + Popper offset (8) = 192; 360 - 192 - 8 padding = 160.
        expect(popover.style.maxHeight).to.equal('160px')
      })
    } finally {
      HTMLElement.prototype.getBoundingClientRect = originalGetRect
      if (originalInnerHeight) {
        Object.defineProperty(window, 'innerHeight', originalInnerHeight)
      }
    }
  })
})

describe('<PdfPreviewHybridToolbar /> responsive modes', function () {
  let originalResizeObserver: typeof window.ResizeObserver | undefined
  let originalGlobalResizeObserver: typeof globalThis.ResizeObserver | undefined
  let originalOffsetWidth: PropertyDescriptor | undefined
  let originalClientWidth: PropertyDescriptor | undefined
  let originalScrollWidth: PropertyDescriptor | undefined
  let resizeCallbacks: Array<() => void> = []
  let currentWidth = 0
  let currentScrollWidth: number | null = null

  function mockDimensions(width: number, scrollWidth: number | null = null) {
    currentWidth = width
    currentScrollWidth = scrollWidth
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() {
        return currentWidth
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
      configurable: true,
      get() {
        return currentWidth
      },
    })
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get() {
        if (
          this.classList?.contains('toolbar-pdf-hybrid') &&
          this.classList?.contains('pdf-toolbar-mode-full') &&
          currentScrollWidth !== null
        ) {
          return currentScrollWidth
        }
        return currentWidth
      },
    })
    resizeCallbacks = []
    class MockResizeObserver {
      callback: ResizeObserverCallback
      target: Element | null = null
      constructor(cb: ResizeObserverCallback) {
        this.callback = cb
      }
      observe(el: Element) {
        this.target = el
        resizeCallbacks.push(() => {
          this.callback([{ target: el } as ResizeObserverEntry], this as any)
        })
      }
      unobserve() {}
      disconnect() {}
    }
    window.ResizeObserver = MockResizeObserver as any
    globalThis.ResizeObserver = MockResizeObserver as any
  }

  beforeEach(function () {
    originalResizeObserver = window.ResizeObserver
    originalGlobalResizeObserver = globalThis.ResizeObserver
    originalOffsetWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'offsetWidth'
    )
    originalClientWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientWidth'
    )
    originalScrollWidth = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'scrollWidth'
    )
  })

  afterEach(function () {
    if (originalOffsetWidth) {
      Object.defineProperty(
        HTMLElement.prototype,
        'offsetWidth',
        originalOffsetWidth
      )
    } else {
      delete (HTMLElement.prototype as any).offsetWidth
    }
    if (originalClientWidth) {
      Object.defineProperty(
        HTMLElement.prototype,
        'clientWidth',
        originalClientWidth
      )
    } else {
      delete (HTMLElement.prototype as any).clientWidth
    }
    if (originalScrollWidth) {
      Object.defineProperty(
        HTMLElement.prototype,
        'scrollWidth',
        originalScrollWidth
      )
    } else {
      delete (HTMLElement.prototype as any).scrollWidth
    }
    if (originalResizeObserver) {
      window.ResizeObserver = originalResizeObserver
    } else {
      delete (window as any).ResizeObserver
    }
    if (originalGlobalResizeObserver) {
      globalThis.ResizeObserver = originalGlobalResizeObserver
    } else {
      delete (globalThis as any).ResizeObserver
    }
  })

  function renderHybridToolbar(
    width: number,
    compileOverrides: Record<string, unknown> = {},
    scrollWidth: number | null = null
  ) {
    mockDimensions(width, scrollWidth)
    const compileContext = {
      animateCompileDropdownArrow: false,
      autoCompile: true,
      compiling: false,
      draft: false,
      error: undefined,
      hasChanges: false,
      isNetworkStalled: false,
      logEntries: { errors: [], warnings: [] },
      pdfDownloadUrl: '/download.pdf',
      pdfFile: { pdfUrl: '/doc.pdf', pdfDownloadUrl: '/download.pdf' },
      recompileFromScratch: sinon.stub(),
      setAutoCompile: sinon.stub(),
      setDraft: sinon.stub(),
      setStopOnFirstError: sinon.stub(),
      setStopOnValidationError: sinon.stub(),
      showLogs: false,
      startCompile: sinon.stub(),
      stopCompile: sinon.stub(),
      stopOnFirstError: false,
      stopOnValidationError: true,
      stoppedOnFirstError: false,
      toggleLogs: sinon.stub(),
      ...compileOverrides,
    }
    const layoutContext = {
      detachRole: null,
      detachIsLinked: false,
      focusMode: false,
      pdfLayout: 'sideBySide',
      restoreView: sinon.stub(),
    }
    const projectContext = {
      projectId: 'proj-1',
      project: { _id: 'proj-1', rootDocId: 'main-id' },
    }
    const openDocContext = {
      currentDocumentId: 'main-id',
      openDocName: 'main.tex',
      currentDocument: null,
    }
    const fileTreePathContext = {
      pathInFolder: () => 'main.tex',
    }
    const splitTest = {
      splitTestVariants: {},
      splitTestInfo: {},
    }
    return render(
      <UserContext.Provider value={{ id: 'user-1' } as any}>
        <SplitTestContext.Provider value={splitTest as any}>
          <ProjectContext.Provider value={projectContext as any}>
            <LayoutContext.Provider value={layoutContext as any}>
              <CommandRegistryProvider>
                <EditorOpenDocContext.Provider value={openDocContext as any}>
                  <FileTreePathContext.Provider
                    value={fileTreePathContext as any}
                  >
                    <DetachCompileContext.Provider
                      value={compileContext as any}
                    >
                      <PdfPreviewProvider>
                        <PdfPreviewHybridToolbar />
                      </PdfPreviewProvider>
                    </DetachCompileContext.Provider>
                  </FileTreePathContext.Provider>
                </EditorOpenDocContext.Provider>
              </CommandRegistryProvider>
            </LayoutContext.Provider>
          </ProjectContext.Provider>
        </SplitTestContext.Provider>
      </UserContext.Provider>
    )
  }

  it('moves Logs and Download into the overflow menu at 276 px and hides the file label', function () {
    const { container } = renderHybridToolbar(276)
    const toolbar = container.querySelector('.toolbar-pdf-hybrid')
    expect(toolbar?.className).to.include('pdf-toolbar-mode-narrow')
    screen.getByRole('button', { name: 'Recompile' })
    screen.getByRole('button', { name: 'View options' })
    expect(screen.queryByRole('button', { name: 'View logs' })).to.equal(null)
    expect(screen.queryByRole('link', { name: 'Download PDF' })).to.equal(null)
    expect(screen.queryByTestId('pdf-compile-file')).to.equal(null)
  })

  it('keeps the file label in compact mode (360 px) while overflowing Logs and Download', function () {
    const { container } = renderHybridToolbar(360)
    const toolbar = container.querySelector('.toolbar-pdf-hybrid')
    expect(toolbar?.className).to.include('pdf-toolbar-mode-compact')
    screen.getByRole('button', { name: 'Recompile' })
    screen.getByRole('button', { name: 'View options' })
    screen.getByTestId('pdf-compile-file')
    expect(screen.queryByRole('button', { name: 'View logs' })).to.equal(null)
  })

  it('renders a compact Back to PDF button when logs are open at 276 px', function () {
    renderHybridToolbar(276, { showLogs: true })
    const back = screen.getByRole('button', { name: 'Back to PDF' })
    expect(back.className).to.include('pdf-toolbar-btn')
    expect(screen.queryByRole('button', { name: 'View options' })).to.equal(
      null
    )
  })

  it('keeps Logs and Download directly on the toolbar in full mode (500 px)', function () {
    const { container } = renderHybridToolbar(500)
    const toolbar = container.querySelector('.toolbar-pdf-hybrid')
    expect(toolbar?.className).to.include('pdf-toolbar-mode-full')
    screen.getByRole('button', { name: 'View logs' })
    screen.getByRole('link', { name: 'Download PDF' })
    expect(screen.queryByRole('button', { name: 'View options' })).to.equal(
      null
    )
  })

  it('stays narrow before width is measured when ResizeObserver is unavailable', function () {
    const { container } = renderHybridToolbar(0)
    const toolbar = container.querySelector('.toolbar-pdf-hybrid')
    expect(toolbar?.className).to.include('pdf-toolbar-mode-narrow')
  })

  it('steps down when measured scrollWidth exceeds clientWidth (e.g. longer translated labels)', function () {
    const { container } = renderHybridToolbar(500, {}, 540)
    const toolbar = container.querySelector('.toolbar-pdf-hybrid')
    expect(toolbar?.className).to.include('pdf-toolbar-mode-compact')
    screen.getByRole('button', { name: 'View options' })

    // Widening slightly within the hysteresis band must not flicker back to full
    act(() => {
      currentWidth = 548
      currentScrollWidth = 540
      resizeCallbacks.forEach(cb => cb())
    })
    expect(toolbar?.className).to.include('pdf-toolbar-mode-compact')

    // Widening past requiredWidth + hysteresis restores full mode
    act(() => {
      currentWidth = 560
      currentScrollWidth = 540
      resizeCallbacks.forEach(cb => cb())
    })
    expect(toolbar?.className).to.include('pdf-toolbar-mode-full')
  })

  it('re-checks overflow when Draft turns on at a tight width', function () {
    const compileOverrides: Record<string, unknown> = { draft: false }
    mockDimensions(500, 540)
    const makeCompileContext = (draft: boolean) => ({
      animateCompileDropdownArrow: false,
      autoCompile: true,
      compiling: false,
      draft,
      error: undefined,
      hasChanges: false,
      isNetworkStalled: false,
      logEntries: { errors: [], warnings: [] },
      pdfDownloadUrl: '/download.pdf',
      pdfFile: { pdfUrl: '/doc.pdf', pdfDownloadUrl: '/download.pdf' },
      recompileFromScratch: sinon.stub(),
      setAutoCompile: sinon.stub(),
      setDraft: sinon.stub(),
      setStopOnFirstError: sinon.stub(),
      setStopOnValidationError: sinon.stub(),
      showLogs: false,
      startCompile: sinon.stub(),
      stopCompile: sinon.stub(),
      stopOnFirstError: false,
      stopOnValidationError: true,
      stoppedOnFirstError: false,
      toggleLogs: sinon.stub(),
    })
    const wrap = (draft: boolean) => (
      <UserContext.Provider value={{ id: 'user-1' } as any}>
        <SplitTestContext.Provider
          value={{ splitTestVariants: {}, splitTestInfo: {} } as any}
        >
          <ProjectContext.Provider
            value={
              {
                projectId: 'proj-1',
                project: { _id: 'proj-1', rootDocId: 'main-id' },
              } as any
            }
          >
            <LayoutContext.Provider
              value={
                {
                  detachRole: null,
                  detachIsLinked: false,
                  focusMode: false,
                  pdfLayout: 'sideBySide',
                  restoreView: sinon.stub(),
                } as any
              }
            >
              <CommandRegistryProvider>
                <EditorOpenDocContext.Provider
                  value={
                    {
                      currentDocumentId: 'main-id',
                      openDocName: 'main.tex',
                      currentDocument: null,
                    } as any
                  }
                >
                  <FileTreePathContext.Provider
                    value={{ pathInFolder: () => 'main.tex' } as any}
                  >
                    <DetachCompileContext.Provider
                      value={makeCompileContext(draft) as any}
                    >
                      <PdfPreviewProvider>
                        <PdfPreviewHybridToolbar />
                      </PdfPreviewProvider>
                    </DetachCompileContext.Provider>
                  </FileTreePathContext.Provider>
                </EditorOpenDocContext.Provider>
              </CommandRegistryProvider>
            </LayoutContext.Provider>
          </ProjectContext.Provider>
        </SplitTestContext.Provider>
      </UserContext.Provider>
    )
    currentScrollWidth = 480
    const { container, rerender } = render(
      wrap(Boolean(compileOverrides.draft))
    )
    const toolbar = container.querySelector('.toolbar-pdf-hybrid')
    expect(toolbar?.className).to.include('pdf-toolbar-mode-full')

    currentScrollWidth = 530
    rerender(wrap(true))
    expect(toolbar?.className).to.include('pdf-toolbar-mode-compact')
  })

  it('restores focus to the overflow button when closing Bookmarks in narrow mode', async function () {
    const viewerParent = document.createElement('div')
    const pdfContainer = document.createElement('div')
    viewerParent.appendChild(pdfContainer)
    document.body.appendChild(viewerParent)
    try {
      const pdfJsWrapper = {
        container: pdfContainer,
        eventBus: { on: sinon.stub(), off: sinon.stub() },
        getOutline: sinon.stub().resolves([]),
        goToDestination: sinon.stub().resolves(),
      } as any
      mockDimensions(276)
      const compileContext = {
        activeOverallTheme: 'light',
        animateCompileDropdownArrow: false,
        autoCompile: true,
        compiling: false,
        darkModePdf: false,
        draft: false,
        error: undefined,
        hasChanges: false,
        isNetworkStalled: false,
        logEntries: { errors: [], warnings: [] },
        pdfDownloadUrl: '/download.pdf',
        pdfFile: { pdfUrl: '/doc.pdf', pdfDownloadUrl: '/download.pdf' },
        pdfViewer: 'pdfjs',
        recompileFromScratch: sinon.stub(),
        setAutoCompile: sinon.stub(),
        setDarkModePdf: sinon.stub(),
        setDraft: sinon.stub(),
        setStopOnFirstError: sinon.stub(),
        setStopOnValidationError: sinon.stub(),
        showLogs: false,
        startCompile: sinon.stub(),
        stopCompile: sinon.stub(),
        stopOnFirstError: false,
        stopOnValidationError: true,
        stoppedOnFirstError: false,
        toggleLogs: sinon.stub(),
      }
      render(
        <UserContext.Provider value={{ id: 'user-1' } as any}>
          <SplitTestContext.Provider
            value={{ splitTestVariants: {}, splitTestInfo: {} } as any}
          >
            <ProjectContext.Provider
              value={
                {
                  projectId: 'proj-1',
                  project: { _id: 'proj-1', rootDocId: 'main-id' },
                } as any
              }
            >
              <LayoutContext.Provider
                value={
                  {
                    detachRole: null,
                    detachIsLinked: false,
                    focusMode: false,
                    pdfLayout: 'sideBySide',
                    restoreView: sinon.stub(),
                    view: 'editor',
                  } as any
                }
              >
                <CommandRegistryProvider>
                  <EditorOpenDocContext.Provider
                    value={
                      {
                        currentDocumentId: 'main-id',
                        openDocName: 'main.tex',
                        currentDocument: null,
                      } as any
                    }
                  >
                    <FileTreePathContext.Provider
                      value={{ pathInFolder: () => 'main.tex' } as any}
                    >
                      <DetachCompileContext.Provider
                        value={compileContext as any}
                      >
                        <PdfPreviewProvider>
                          <PdfPreviewHybridToolbar />
                          <PdfViewerControlsToolbar
                            requestPresentationMode={sinon.stub()}
                            setZoom={sinon.stub()}
                            rawScale={1}
                            setPage={sinon.stub()}
                            page={1}
                            totalPages={3}
                            pdfContainer={pdfContainer}
                            pdfJsWrapper={pdfJsWrapper}
                          />
                        </PdfPreviewProvider>
                      </DetachCompileContext.Provider>
                    </FileTreePathContext.Provider>
                  </EditorOpenDocContext.Provider>
                </CommandRegistryProvider>
              </LayoutContext.Provider>
            </ProjectContext.Provider>
          </SplitTestContext.Provider>
        </UserContext.Provider>
      )

      const trigger = screen.getByRole('button', { name: 'View options' })
      fireEvent.click(trigger)
      const bookmarksButton = await screen.findByRole('button', {
        name: 'Bookmarks',
      })
      fireEvent.click(bookmarksButton)

      const panel = await screen.findByRole('navigation', { name: 'Bookmarks' })
      fireEvent.keyDown(panel, { key: 'Escape' })

      await waitFor(() => {
        expect(
          screen.queryByRole('navigation', { name: 'Bookmarks' })
        ).to.equal(null)
        expect(document.activeElement).to.equal(trigger)
      })
    } finally {
      viewerParent.remove()
    }
  })

  it('shows no duplicate toolbar buttons across full, compact and narrow modes', function () {
    const { container } = renderHybridToolbar(500)
    const toolbar = container.querySelector('.toolbar-pdf-hybrid')
    expect(toolbar?.className).to.include('pdf-toolbar-mode-full')
    expect(screen.getAllByRole('button', { name: 'View logs' })).to.have.length(
      1
    )
    expect(
      screen.getAllByRole('link', { name: 'Download PDF' })
    ).to.have.length(1)

    act(() => {
      currentWidth = 360
      resizeCallbacks.forEach(cb => cb())
    })
    expect(toolbar?.className).to.include('pdf-toolbar-mode-compact')
    expect(screen.queryByRole('button', { name: 'View logs' })).to.equal(null)
    expect(screen.queryByRole('link', { name: 'Download PDF' })).to.equal(null)
    expect(
      screen.getAllByRole('button', { name: 'View options' })
    ).to.have.length(1)
  })

  it('does not poison full required width with full-wide overflow when shrinking', function () {
    const viewerParent = document.createElement('div')
    const pdfContainer = document.createElement('div')
    viewerParent.appendChild(pdfContainer)
    document.body.appendChild(viewerParent)
    try {
      const pdfJsWrapper = {
        container: pdfContainer,
        eventBus: { on: sinon.stub(), off: sinon.stub() },
        getOutline: sinon.stub().resolves([]),
        goToDestination: sinon.stub().resolves(),
      } as any
      mockDimensions(650)
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
        configurable: true,
        get() {
          if (this.classList?.contains('toolbar-pdf-hybrid')) {
            if (this.querySelector('.pdfjs-page-number-input')) {
              return 650
            }
            if (this.classList?.contains('pdf-toolbar-mode-full')) {
              return 500
            }
          }
          return currentWidth
        },
      })
      const compileContext = {
        activeOverallTheme: 'light',
        animateCompileDropdownArrow: false,
        autoCompile: true,
        compiling: false,
        darkModePdf: false,
        draft: false,
        error: undefined,
        hasChanges: false,
        isNetworkStalled: false,
        logEntries: { errors: [], warnings: [] },
        pdfDownloadUrl: '/download.pdf',
        pdfFile: { pdfUrl: '/doc.pdf', pdfDownloadUrl: '/download.pdf' },
        pdfViewer: 'pdfjs',
        recompileFromScratch: sinon.stub(),
        setAutoCompile: sinon.stub(),
        setDarkModePdf: sinon.stub(),
        setDraft: sinon.stub(),
        setStopOnFirstError: sinon.stub(),
        setStopOnValidationError: sinon.stub(),
        showLogs: false,
        startCompile: sinon.stub(),
        stopCompile: sinon.stub(),
        stopOnFirstError: false,
        stopOnValidationError: true,
        stoppedOnFirstError: false,
        toggleLogs: sinon.stub(),
      }
      const { container } = render(
        <UserContext.Provider value={{ id: 'user-1' } as any}>
          <SplitTestContext.Provider
            value={{ splitTestVariants: {}, splitTestInfo: {} } as any}
          >
            <ProjectContext.Provider
              value={
                {
                  projectId: 'proj-1',
                  project: { _id: 'proj-1', rootDocId: 'main-id' },
                } as any
              }
            >
              <LayoutContext.Provider
                value={
                  {
                    detachRole: null,
                    detachIsLinked: false,
                    focusMode: false,
                    pdfLayout: 'sideBySide',
                    restoreView: sinon.stub(),
                    view: 'editor',
                  } as any
                }
              >
                <CommandRegistryProvider>
                  <EditorOpenDocContext.Provider
                    value={
                      {
                        currentDocumentId: 'main-id',
                        openDocName: 'main.tex',
                        currentDocument: null,
                      } as any
                    }
                  >
                    <FileTreePathContext.Provider
                      value={{ pathInFolder: () => 'main.tex' } as any}
                    >
                      <DetachCompileContext.Provider
                        value={compileContext as any}
                      >
                        <PdfPreviewProvider>
                          <PdfPreviewHybridToolbar />
                          <PdfViewerControlsToolbar
                            requestPresentationMode={sinon.stub()}
                            setZoom={sinon.stub()}
                            rawScale={1}
                            setPage={sinon.stub()}
                            page={1}
                            totalPages={3}
                            pdfContainer={pdfContainer}
                            pdfJsWrapper={pdfJsWrapper}
                          />
                        </PdfPreviewProvider>
                      </DetachCompileContext.Provider>
                    </FileTreePathContext.Provider>
                  </EditorOpenDocContext.Provider>
                </CommandRegistryProvider>
              </LayoutContext.Provider>
            </ProjectContext.Provider>
          </SplitTestContext.Provider>
        </UserContext.Provider>
      )
      const toolbar = container.querySelector('.toolbar-pdf-hybrid')
      expect(toolbar?.className).to.include('pdf-toolbar-mode-full')
      expect(container.querySelector('.pdfjs-page-number-input')).to.exist

      act(() => {
        currentWidth = 580
        resizeCallbacks.forEach(cb => cb())
      })

      expect(toolbar?.className).to.include('pdf-toolbar-mode-full')
      expect(container.querySelector('.pdfjs-viewer-controls-small')).to.exist
      screen.getByRole('button', { name: 'View logs' })
      expect(container.querySelector('.pdf-toolbar-overflow-button')).to.equal(
        null
      )
    } finally {
      viewerParent.remove()
    }
  })

  it('waits for portaled viewer controls to commit before checking overflow when stepping up to full', function () {
    const viewerParent = document.createElement('div')
    const pdfContainer = document.createElement('div')
    viewerParent.appendChild(pdfContainer)
    document.body.appendChild(viewerParent)
    try {
      const pdfJsWrapper = {
        container: pdfContainer,
        eventBus: { on: sinon.stub(), off: sinon.stub() },
        getOutline: sinon.stub().resolves([]),
        goToDestination: sinon.stub().resolves(),
      } as any
      mockDimensions(360)
      let toolbarCallback: (() => void) | null = null
      class TrackingResizeObserver {
        callback: ResizeObserverCallback
        constructor(cb: ResizeObserverCallback) {
          this.callback = cb
        }
        observe(el: Element) {
          if (el.classList?.contains('toolbar-pdf-hybrid')) {
            toolbarCallback = () => {
              this.callback(
                [{ target: el } as ResizeObserverEntry],
                this as any
              )
            }
          }
        }
        unobserve() {}
        disconnect() {}
      }
      window.ResizeObserver = TrackingResizeObserver as any
      globalThis.ResizeObserver = TrackingResizeObserver as any
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
        configurable: true,
        get() {
          if (this.classList?.contains('toolbar-pdf-hybrid')) {
            if (this.querySelector('.pdfjs-viewer-controls-small')) {
              return 500
            }
            if (this.classList?.contains('pdf-toolbar-mode-full')) {
              return 400
            }
          }
          return currentWidth
        },
      })
      const compileContext = {
        activeOverallTheme: 'light',
        animateCompileDropdownArrow: false,
        autoCompile: true,
        compiling: false,
        darkModePdf: false,
        draft: false,
        error: undefined,
        hasChanges: false,
        isNetworkStalled: false,
        logEntries: { errors: [], warnings: [] },
        pdfDownloadUrl: '/download.pdf',
        pdfFile: { pdfUrl: '/doc.pdf', pdfDownloadUrl: '/download.pdf' },
        pdfViewer: 'pdfjs',
        recompileFromScratch: sinon.stub(),
        setAutoCompile: sinon.stub(),
        setDarkModePdf: sinon.stub(),
        setDraft: sinon.stub(),
        setStopOnFirstError: sinon.stub(),
        setStopOnValidationError: sinon.stub(),
        showLogs: false,
        startCompile: sinon.stub(),
        stopCompile: sinon.stub(),
        stopOnFirstError: false,
        stopOnValidationError: true,
        stoppedOnFirstError: false,
        toggleLogs: sinon.stub(),
      }
      const { container } = render(
        <UserContext.Provider value={{ id: 'user-1' } as any}>
          <SplitTestContext.Provider
            value={{ splitTestVariants: {}, splitTestInfo: {} } as any}
          >
            <ProjectContext.Provider
              value={
                {
                  projectId: 'proj-1',
                  project: { _id: 'proj-1', rootDocId: 'main-id' },
                } as any
              }
            >
              <LayoutContext.Provider
                value={
                  {
                    detachRole: null,
                    detachIsLinked: false,
                    focusMode: false,
                    pdfLayout: 'sideBySide',
                    restoreView: sinon.stub(),
                    view: 'editor',
                  } as any
                }
              >
                <CommandRegistryProvider>
                  <EditorOpenDocContext.Provider
                    value={
                      {
                        currentDocumentId: 'main-id',
                        openDocName: 'main.tex',
                        currentDocument: null,
                      } as any
                    }
                  >
                    <FileTreePathContext.Provider
                      value={{ pathInFolder: () => 'main.tex' } as any}
                    >
                      <DetachCompileContext.Provider
                        value={compileContext as any}
                      >
                        <PdfPreviewProvider>
                          <PdfPreviewHybridToolbar />
                          <PdfViewerControlsToolbar
                            requestPresentationMode={sinon.stub()}
                            setZoom={sinon.stub()}
                            rawScale={1}
                            setPage={sinon.stub()}
                            page={1}
                            totalPages={3}
                            pdfContainer={pdfContainer}
                            pdfJsWrapper={pdfJsWrapper}
                          />
                        </PdfPreviewProvider>
                      </DetachCompileContext.Provider>
                    </FileTreePathContext.Provider>
                  </EditorOpenDocContext.Provider>
                </CommandRegistryProvider>
              </LayoutContext.Provider>
            </ProjectContext.Provider>
          </SplitTestContext.Provider>
        </UserContext.Provider>
      )
      const toolbar = container.querySelector('.toolbar-pdf-hybrid')
      expect(toolbar?.className).to.include('pdf-toolbar-mode-compact')

      expect(toolbarCallback).to.be.a('function')
      act(() => {
        currentWidth = 460
        // Only fire the outer toolbar observer, simulating before controls ResizeObserver runs.
        toolbarCallback!()
      })

      expect(toolbar?.className).to.include('pdf-toolbar-mode-compact')
      screen.getByRole('button', { name: 'View options' })
    } finally {
      viewerParent.remove()
    }
  })
})
