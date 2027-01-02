import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { retryImport } from '@/utils/retry-import'
import getMeta from '@/utils/meta'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import {
  OpenTool,
  useInsertTool,
} from '../../../../editor-toolbox/frontend/js/use-insert-tool'

const SlideHelperModal = lazy(() =>
  retryImport(() => import('./slide-helper-modal'))
)
// with the dialog, so that the editor does not start later
const loadLogic = () => import('../deck')
type Logic = Awaited<ReturnType<typeof loadLogic>>

// Rendered inside the editor: the tool Slide layouts
function SlideHelper() {
  const { t } = useTranslation()
  const { open, close } = useInsertTool({
    tool: 'slide-helper',
    command: 'insert-slide',
    label: 'toolbox_slide_layout',
    menuLabel: 'toolbox_slide_layout',
  })
  if (!open) return null
  return (
    <DialogGuard
      tool="slide-helper"
      title={t('toolbox_slide_layout')}
      onClose={close}
    >
      <OpenSlideHelper open={open} close={close} />
    </DialogGuard>
  )
}

function OpenSlideHelper({
  open,
  close,
}: {
  open: OpenTool
  close: () => void
}) {
  const view = useCodeMirrorViewContext()
  const { pathInFolder } = useFileTreePathContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { projectSnapshot, project } = useProjectContext()
  const rootDocId = project?.rootDocId
  const openPath = (currentDocumentId && pathInFolder(currentDocumentId)) || ''
  const rootPath = rootDocId ? pathInFolder(rootDocId) : null
  const mainPath = open.hasPreamble ? openPath : (rootPath ?? openPath)
  const [logic, setLogic] = useState<Logic | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  // null until it is known, '' when it could not be read
  const [main, setMain] = useState<string | null>(() =>
    open.hasPreamble ? view.state.doc.toString() : null
  )

  useEffect(() => {
    let current = true
    loadLogic().then(
      logic => current && setLogic(logic),
      error => current && setLoadError(error)
    )
    if (!open.hasPreamble) {
      projectSnapshot
        .refresh()
        .catch(debugConsole.error)
        .then(() => {
          if (!current) return
          setMain((rootPath && projectSnapshot.getDocContents(rootPath)) || '')
        })
    }
    return () => {
      current = false
    }
    // as the project is when the dialog opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectSnapshot])

  const insert = useCallback(
    (code: string, needs: PreambleNeeds) => {
      if (!logic) return
      if (view.state.readOnly || !view.dom.isConnected) {
        close()
        return
      }
      // the text as it is now: somebody else may have typed meanwhile
      const doc = view.state.doc.toString()
      const { at, insert, offset } = logic.slideInsertion(
        doc,
        view.state.selection.main.to,
        code
      )
      const preamble = logic.preambleFor(
        doc,
        needs,
        code.includes('\\texthindi{')
      )
      const shift = preamble.reduce(
        (total, change) =>
          change.to <= at
            ? total + change.insert.length - (change.to - change.from)
            : total,
        0
      )
      const start = at + shift + offset
      view.dispatch({
        changes: [...preamble, { from: at, to: at, insert }],
        // in the new slide, so that the next one comes after it
        selection: { anchor: start + code.length },
        effects: EditorView.scrollIntoView(start, { y: 'center' }),
        annotations: isolateHistory.of('full'),
        userEvent: 'input.slide-helper',
      })
      close()
    },
    [close, logic, view]
  )

  const start = useMemo(() => {
    if (!logic || main === null) return null
    const doc = view.state.doc.toString()
    const deck =
      logic.readDeck(main) ??
      // a part of a set of slides whose main file is not known
      (!open.hasPreamble && logic.framesIn(doc).length > 0
        ? logic.USUAL_DECK
        : null)
    return {
      deck,
      after: logic.placeForSlide(doc, view.state.selection.main.to).after,
    }
  }, [logic, main, open.hasPreamble, view])

  // the guard around the dialog says that it could not be loaded
  if (loadError) throw loadError
  if (!start) return null
  return (
    <Suspense fallback={null}>
      <SlideHelperModal
        deck={start.deck}
        after={start.after}
        main={main ?? ''}
        mainPath={mainPath}
        hasPreamble={open.hasPreamble}
        onInsert={insert}
        onClose={close}
      />
    </Suspense>
  )
}

export default function SlideHelperController() {
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return canRead ? <SlideHelper /> : null
}
