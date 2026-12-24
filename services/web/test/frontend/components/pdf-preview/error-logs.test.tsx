import { act, fireEvent, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import ErrorLogs from '../../../../frontend/js/features/pdf-preview/components/error-logs'
import { DetachCompileContext } from '../../../../frontend/js/shared/context/detach-compile-context'
import { PdfPreviewProvider } from '../../../../frontend/js/features/pdf-preview/components/pdf-preview-provider'
import { FileTreePathContext } from '../../../../frontend/js/features/file-tree/contexts/file-tree-path'
import { FileTreeOpenProvider } from '../../../../frontend/js/features/ide-react/context/file-tree-open-context'
import { ProjectContext } from '../../../../frontend/js/shared/context/project-context'
import { IdeReactContext } from '../../../../frontend/js/features/ide-react/context/ide-react-context'
import { EditorManagerContext } from '../../../../frontend/js/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '../../../../frontend/js/features/ide-react/context/editor-open-doc-context'
import { EditorPropertiesContext } from '../../../../frontend/js/features/ide-react/context/editor-properties-context'
import { LayoutContext } from '../../../../frontend/js/shared/context/layout-context'
import EventEmitter from '../../../../frontend/js/utils/EventEmitter'

function renderErrorLogs(compileContext: Record<string, unknown>) {
  return render(
    <DetachCompileContext.Provider
      value={
        {
          compiling: false,
          error: undefined,
          logEntries: { all: [], errors: [], warnings: [], typesetting: [] },
          rawLog: undefined,
          validationIssues: undefined,
          stoppedOnFirstError: false,
          isNetworkStalled: false,
          syncToEntry: sinon.stub(),
          startCompile: sinon.stub(),
          ...compileContext,
        } as any
      }
    >
      <ProjectContext.Provider
        value={
          {
            project: { _id: 'p1', rootDocId: 'd1', owner: { _id: 'u1' } },
            projectId: 'p1',
          } as any
        }
      >
        <IdeReactContext.Provider
          value={
            {
              eventEmitter: new EventEmitter(),
              projectJoined: true,
            } as any
          }
        >
          <EditorManagerContext.Provider
            value={
              {
                openDocWithId: sinon.stub(),
                openInitialDoc: sinon.stub(),
              } as any
            }
          >
            <EditorOpenDocContext.Provider
              value={{ currentDocumentId: 'd1' } as any}
            >
              <EditorPropertiesContext.Provider
                value={{ showVisualForFile: () => false } as any}
              >
                <LayoutContext.Provider
                  value={{ setOpenFile: sinon.stub() } as any}
                >
                  <FileTreePathContext.Provider
                    value={
                      {
                        dirname: sinon.stub(),
                        findEntityByPath: sinon.stub().returns(null),
                        pathInFolder: sinon.stub(),
                        previewByPath: sinon.stub(),
                      } as any
                    }
                  >
                    <FileTreeOpenProvider>
                      <PdfPreviewProvider>
                        <ErrorLogs />
                      </PdfPreviewProvider>
                    </FileTreeOpenProvider>
                  </FileTreePathContext.Provider>
                </LayoutContext.Provider>
              </EditorPropertiesContext.Provider>
            </EditorOpenDocContext.Provider>
          </EditorManagerContext.Provider>
        </IdeReactContext.Provider>
      </ProjectContext.Provider>
    </DetachCompileContext.Provider>
  )
}

describe('<ErrorLogs /> compiling status', function () {
  let clock: sinon.SinonFakeTimers

  beforeEach(function () {
    clock = sinon.useFakeTimers()
    window.metaAttributesCache.set('ol-compileSettings', {
      compileTimeout: 120,
    })
  })

  afterEach(function () {
    clock.restore()
    window.metaAttributesCache.delete('ol-compileSettings')
  })

  it('shows compiling elapsed seconds and notes errors are from the last compile', function () {
    renderErrorLogs({
      compiling: true,
      logEntries: {
        all: [
          {
            key: 'e1',
            level: 'error',
            message: 'Undefined control sequence.',
            raw: '! Undefined control sequence.',
          },
        ],
        errors: [
          {
            key: 'e1',
            level: 'error',
            message: 'Undefined control sequence.',
            raw: '! Undefined control sequence.',
          },
        ],
        warnings: [],
        typesetting: [],
      },
    })

    screen.getByText(/Compiling.*0 s/)
    screen.getByText('The errors below are from the last compile.')

    act(() => {
      clock.tick(3000)
    })

    screen.getByText(/Compiling.*3 s/)
  })

  it('notes warnings are from the last compile when there are only warnings', function () {
    renderErrorLogs({
      compiling: true,
      logEntries: {
        all: [
          {
            key: 'w1',
            level: 'warning',
            message: 'Reference undefined',
            raw: 'Reference undefined',
          },
        ],
        errors: [],
        warnings: [
          {
            key: 'w1',
            level: 'warning',
            message: 'Reference undefined',
            raw: 'Reference undefined',
          },
        ],
        typesetting: [],
      },
    })

    screen.getByText(/Compiling.*0 s/)
    screen.getByText('The warnings below are from the last compile.')
  })

  it('shows only compiling elapsed seconds when there are no prior issues', function () {
    renderErrorLogs({ compiling: true })

    screen.getByText(/Compiling.*0 s/)
    expect(screen.queryByText(/from the last compile/)).to.not.exist
  })

  it('does not show the compiling notice when not compiling', function () {
    renderErrorLogs({ compiling: false, error: 'failure' })

    expect(screen.queryByText(/Compiling/)).to.not.exist
    expect(screen.queryByText(/from the last compile/)).to.not.exist
  })

  it('does not announce ticking elapsed seconds to screen readers', function () {
    renderErrorLogs({
      compiling: true,
      logEntries: {
        all: [
          {
            key: 'e1',
            level: 'error',
            message: 'Undefined control sequence.',
            raw: '! Undefined control sequence.',
          },
        ],
        errors: [
          {
            key: 'e1',
            level: 'error',
            message: 'Undefined control sequence.',
            raw: '! Undefined control sequence.',
          },
        ],
        warnings: [],
        typesetting: [],
      },
    })

    const liveRegion = screen.getByRole('status')
    expect(liveRegion.getAttribute('aria-live')).to.equal('polite')
    expect(liveRegion.textContent).to.not.match(/\d+\s*s/)
    expect(screen.queryByRole('alert')).to.not.exist

    act(() => {
      clock.tick(3000)
    })

    screen.getByText(/Compiling.*3 s/)
    expect(liveRegion.textContent).to.not.match(/\d+\s*s/)
  })

  it('delays the compiling notice during auto-compile so fast compiles do not flicker', function () {
    const { rerender } = renderErrorLogs({
      compiling: true,
      autoCompile: true,
    })

    expect(screen.queryByText(/Compiling/)).to.not.exist

    act(() => {
      clock.tick(800)
    })
    expect(screen.queryByText(/Compiling/)).to.not.exist

    act(() => {
      clock.tick(700)
    })
    screen.getByText(/Compiling.*1 s/)

    rerender(
      <DetachCompileContext.Provider
        value={
          {
            compiling: false,
            autoCompile: true,
            error: undefined,
            logEntries: { all: [], errors: [], warnings: [], typesetting: [] },
            rawLog: undefined,
            validationIssues: undefined,
            stoppedOnFirstError: false,
            isNetworkStalled: false,
            syncToEntry: sinon.stub(),
            startCompile: sinon.stub(),
          } as any
        }
      >
        <ProjectContext.Provider
          value={
            {
              project: { _id: 'p1', rootDocId: 'd1', owner: { _id: 'u1' } },
              projectId: 'p1',
            } as any
          }
        >
          <IdeReactContext.Provider
            value={
              {
                eventEmitter: new EventEmitter(),
                projectJoined: true,
              } as any
            }
          >
            <EditorManagerContext.Provider
              value={
                {
                  openDocWithId: sinon.stub(),
                  openInitialDoc: sinon.stub(),
                } as any
              }
            >
              <EditorOpenDocContext.Provider
                value={{ currentDocumentId: 'd1' } as any}
              >
                <EditorPropertiesContext.Provider
                  value={{ showVisualForFile: () => false } as any}
                >
                  <LayoutContext.Provider
                    value={{ setOpenFile: sinon.stub() } as any}
                  >
                    <FileTreePathContext.Provider
                      value={
                        {
                          dirname: sinon.stub(),
                          findEntityByPath: sinon.stub().returns(null),
                          pathInFolder: sinon.stub(),
                          previewByPath: sinon.stub(),
                        } as any
                      }
                    >
                      <FileTreeOpenProvider>
                        <PdfPreviewProvider>
                          <ErrorLogs />
                        </PdfPreviewProvider>
                      </FileTreeOpenProvider>
                    </FileTreePathContext.Provider>
                  </LayoutContext.Provider>
                </EditorPropertiesContext.Provider>
              </EditorOpenDocContext.Provider>
            </EditorManagerContext.Provider>
          </IdeReactContext.Provider>
        </ProjectContext.Provider>
      </DetachCompileContext.Provider>
    )
    expect(screen.queryByText(/Compiling/)).to.not.exist
  })

  it('matches the last-compile message to the active tab and ignores empty validation-problems', function () {
    renderErrorLogs({
      compiling: true,
      error: 'validation-problems',
      validationIssues: {},
      logEntries: {
        all: [
          {
            key: 'e1',
            level: 'error',
            message: 'Err',
            raw: '! Err',
          },
          {
            key: 'w1',
            level: 'warning',
            message: 'Warn',
            raw: 'Warn',
          },
        ],
        errors: [
          {
            key: 'e1',
            level: 'error',
            message: 'Err',
            raw: '! Err',
          },
        ],
        warnings: [
          {
            key: 'w1',
            level: 'warning',
            message: 'Warn',
            raw: 'Warn',
          },
        ],
        typesetting: [],
      },
    })

    screen.getByText('The errors below are from the last compile.')

    fireEvent.click(screen.getByRole('tab', { name: /Warnings/i }))
    screen.getByText('The warnings below are from the last compile.')

    fireEvent.click(screen.getByRole('tab', { name: /Info/i }))
    expect(screen.queryByText(/from the last compile/)).to.not.exist
  })
})
