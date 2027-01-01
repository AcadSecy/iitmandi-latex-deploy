import { useCallback, useState, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandProvider } from '@/features/ide-react/hooks/use-command-provider'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectContext } from '@/shared/context/project-context'
import { useActiveOverallTheme } from '@/shared/hooks/use-active-overall-theme'
import withErrorBoundary from '@/infrastructure/error-boundary'
import { debugConsole } from '@/utils/debugging'
import getMeta from '@/utils/meta'
import { isToolOn } from '../../../../editor-toolbox/frontend/js/tool-switch'
import type { Place } from '../read-document'
import MapFailed from './map-failed'
import type { ProjectMapDialogProps } from './project-map-dialog'

export const PROJECT_MAP_COMMAND = 'project-map'

let guardedDialog: ComponentType<ProjectMapDialogProps> | null = null
/** An error in the map closes the map and leaves the editor alone */
function guarded(Dialog: ComponentType<ProjectMapDialogProps>) {
  guardedDialog ??= withErrorBoundary(Dialog, () => (
    <MapFailed />
  )) as ComponentType<ProjectMapDialogProps>
  return guardedDialog
}

// Outside the code editor, so that the map also opens for readers and beside
// a picture or the PDF. It only reads the project.
function ProjectMap() {
  const { t } = useTranslation()
  const { projectSnapshot, project, name } = useProjectContext()
  const { pathInFolder, findEntityByPath, previewByPath } =
    useFileTreePathContext()
  const { openDocWithId, openFileWithId } = useEditorManagerContext()
  const theme = useActiveOverallTheme()
  const [open, setOpen] = useState(false)
  // Loaded by hand and not with React.lazy: without a connection that would
  // take the editor down with it, and never try again
  const [Dialog, setDialog] =
    useState<ComponentType<ProjectMapDialogProps> | null>(null)
  const [failed, setFailed] = useState(false)

  const show = useCallback(async () => {
    setFailed(false)
    setOpen(true)
    try {
      const { default: ProjectMapDialog } = await import('./project-map-dialog')
      setDialog(() => guarded(ProjectMapDialog))
    } catch (error) {
      debugConsole.error(error)
      setFailed(true)
    }
  }, [])

  const rootDocId = project?.rootDocId
  const load = useCallback(
    async (signal?: AbortSignal) => {
      const [{ pauser, readProjectFiles }, { readDocument }] =
        await Promise.all([
          import('../project-files'),
          import('../read-document'),
        ])
      const files = await readProjectFiles(projectSnapshot)
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError')
      const root = rootDocId ? pathInFolder(rootDocId) : null
      return await readDocument(files, root, pauser(), signal)
    },
    [pathInFolder, projectSnapshot, rootDocId]
  )

  const openPlace = useCallback(
    (place: Place) => {
      const found = findEntityByPath(place.path)
      if (!found || found.type === 'folder') return
      setOpen(false)
      if (found.type === 'doc') {
        openDocWithId(found.entity._id, { gotoLine: place.line, gotoColumn: 0 })
      } else {
        openFileWithId(found.entity._id)
      }
    },
    [findEntityByPath, openDocWithId, openFileWithId]
  )

  const pictureOf = useCallback(
    (paths: string[]) => {
      for (const path of paths) {
        const found = previewByPath(path)
        if (found && /^(?:png|jpe?g|gif|webp)$/i.test(found.extension)) {
          return found.url
        }
      }
      return null
    },
    [previewByPath]
  )

  useCommandProvider(
    () => [
      {
        id: PROJECT_MAP_COMMAND,
        label: t('project_map'),
        handler: show,
      },
    ],
    [show, t]
  )

  const close = () => setOpen(false)
  if (!open) return null
  if (failed) return <MapFailed onClose={close} />
  if (!Dialog) return null
  return (
    <Dialog
      projectName={name}
      theme={theme}
      load={load}
      openPlace={openPlace}
      pictureOf={pictureOf}
      onClose={close}
    />
  )
}

export default function ProjectMapController() {
  // Visitors with a read-only link may not read the project's history, which
  // the texts of all files come from (as in the word count)
  const canRead = !getMeta('ol-isRestrictedTokenMember')
  return isToolOn('project-map') && canRead ? <ProjectMap /> : null
}
