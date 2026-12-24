import { EditorLoadingPane } from '@/features/ide-react/components/editor/editor-loading-pane'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreeOpenContext } from '@/features/ide-react/context/file-tree-open-context'
import classNames from 'classnames'
import SourceEditor from '@/features/source-editor/components/source-editor'
import { Panel, PanelGroup } from 'react-resizable-panels'
import { VerticalResizeHandle } from '@/features/ide-react/components/resize/vertical-resize-handle'
import { FC, Suspense } from 'react'
import { FullSizeLoadingSpinner } from '@/shared/components/loading-spinner'
import SymbolPalettePane from '@/features/ide-react/components/editor/symbol-palette-pane'
import { useEditorPropertiesContext } from '@/features/ide-react/context/editor-properties-context'
import { isSplitTestEnabled } from '@/utils/splitTestUtils'
import importOverleafModules from '../../../../../macros/import-overleaf-module.macro'
import { useFeatureFlag } from '@/shared/context/split-test-context.tsx'
import { getVisualEditorComponent } from '@/features/source-editor/utils/visual-editor'

const [pythonRunnerModule] = importOverleafModules('pythonRunner') as {
  import: { PythonEditorSplit: FC }
}[]

export const Editor = () => {
  const { opening, errorState, showSymbolPalette, showVisual } =
    useEditorPropertiesContext()
  const { selectedEntityCount, openEntity } = useFileTreeOpenContext()
  const { currentDocumentId, currentDocument, openDocName } =
    useEditorOpenDocContext()

  const drawEnabled = useFeatureFlag('symbol-recognition')

  if (!currentDocumentId) {
    return null
  }

  const isLoading = Boolean(
    (!currentDocument || opening) && !errorState && currentDocumentId
  )

  const isPythonDocument =
    openEntity?.type === 'doc' &&
    openEntity.entity.name.toLowerCase().endsWith('.py')

  // a form, such as the one for references, has no place to put a symbol, and
  // it would cover the button that closes the palette
  const hasFormEditor =
    showVisual &&
    openDocName != null &&
    getVisualEditorComponent(openDocName) != null

  return (
    <div
      className={classNames('ide-redesign-editor-content', {
        hidden: openEntity?.type !== 'doc' || selectedEntityCount !== 1,
      })}
    >
      <PanelGroup
        autoSaveId="ide-redesign-editor-symbol-palette"
        direction="vertical"
      >
        <Panel
          id="ide-redesign-panel-source-editor"
          order={1}
          className="ide-redesign-editor-panel"
        >
          {pythonRunnerModule &&
          isPythonDocument &&
          isSplitTestEnabled('overleaf-code') ? (
            <pythonRunnerModule.import.PythonEditorSplit />
          ) : (
            <SourceEditor />
          )}
          {isLoading && <EditorLoadingPane />}
        </Panel>
        {showSymbolPalette && !hasFormEditor && (
          <>
            <VerticalResizeHandle id="ide-redesign-editor-symbol-palette" />
            <Panel
              id="ide-redesign-panel-symbol-palette"
              order={2}
              defaultSize={drawEnabled ? 50 : 25}
              minSize={10}
              maxSize={50}
            >
              <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
                <SymbolPalettePane />
              </Suspense>
            </Panel>
          </>
        )}
      </PanelGroup>
    </div>
  )
}
