import { render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import PdfPreviewError from '../../../../frontend/js/features/pdf-preview/components/pdf-preview-error'
import { DetachCompileContext } from '../../../../frontend/js/shared/context/detach-compile-context'
import { FileTreePathContext } from '../../../../frontend/js/features/file-tree/contexts/file-tree-path'
import { FileTreeOpenProvider } from '../../../../frontend/js/features/ide-react/context/file-tree-open-context'
import { ProjectContext } from '../../../../frontend/js/shared/context/project-context'
import { IdeReactContext } from '../../../../frontend/js/features/ide-react/context/ide-react-context'
import { EditorManagerContext } from '../../../../frontend/js/features/ide-react/context/editor-manager-context'
import { EditorOpenDocContext } from '../../../../frontend/js/features/ide-react/context/editor-open-doc-context'
import { EditorPropertiesContext } from '../../../../frontend/js/features/ide-react/context/editor-properties-context'
import { LayoutContext } from '../../../../frontend/js/shared/context/layout-context'
import EventEmitter from '../../../../frontend/js/utils/EventEmitter'

describe('<PdfPreviewError />', function () {
  it('links to the Help contact section when the PDF viewer fails to load', function () {
    render(
      <DetachCompileContext.Provider
        value={{ startCompile: sinon.stub() } as any}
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
              { eventEmitter: new EventEmitter(), projectJoined: true } as any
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
                        <PdfPreviewError error="pdf-viewer-loading-error" />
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

    const contactLink = screen.getByRole('link', { name: 'let us know' })
    expect(contactLink.getAttribute('href')).to.equal('/learn#contact')
  })
})
