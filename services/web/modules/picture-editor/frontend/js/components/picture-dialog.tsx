import { useCallback, useEffect, useMemo, useState } from 'react'
import { useCodeMirrorViewContext } from '@/features/source-editor/components/codemirror-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { debugConsole } from '@/utils/debugging'
import type { Folder } from '../../../../../types/folder'
import { hasPreamble } from '../../../../insert-plot/frontend/js/block-insertion'
import {
  graphicsFolders,
  latexPath,
} from '../../../../figure-grid/frontend/js/pictures'
import { folderAt } from '../../../../slides-maker/frontend/js/add-slides'
import { Change, findPath, includeAt } from '../include-target'
import { savePicture } from '../save-picture'
import { followInclude, insertFigure, replaceInclude } from '../use-picture'
import PictureModal, { ProjectPicture, Saved } from './picture-modal'

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

function filesIn(root: Folder) {
  const paths: string[] = []
  const visit = (folder: Folder, prefix: string) => {
    for (const { name } of folder.fileRefs ?? []) paths.push(prefix + name)
    for (const child of folder.folders ?? []) {
      visit(child, `${prefix}${child.name}/`)
    }
  }
  visit(root, '')
  return paths.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

const isPhoto = (path: string) => /\.(?:png|jpe?g|webp)$/i.test(path)

/** Reads what the dialog needs of the project, and saves the new picture */
export default function PictureDialog({ onClose }: { onClose: () => void }) {
  const view = useCodeMirrorViewContext()
  const { fileTreeData } = useFileTreeData()
  const { previewByPath, pathInFolder } = useFileTreePathContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { projectSnapshot, project, projectId } = useProjectContext()
  const rootDocId = project?.rootDocId

  const [{ target, text }] = useState(() => {
    const text = view.state.doc.toString()
    return { target: includeAt(text, view.state.selection.main.head), text }
  })
  useEffect(() => {
    followInclude(view, target)
    return () => followInclude(view, null)
  }, [target, view])

  const openPath = (currentDocumentId && pathInFolder(currentDocumentId)) || ''
  const isMain = useMemo(() => hasPreamble(text), [text])
  const mainPath = isMain
    ? openPath
    : (rootDocId && pathInFolder(rootDocId)) || openPath
  // the folders for pictures are set in the main file
  const [main, setMain] = useState<string | null>(isMain ? text : null)
  useEffect(() => {
    if (isMain) return
    let current = true
    projectSnapshot
      .refresh()
      .then(() => {
        if (current) setMain(projectSnapshot.getDocContents(mainPath) ?? '')
      })
      .catch((error: unknown) => {
        debugConsole.error(error)
        // the file tree is enough to find most pictures
        if (current) setMain('')
      })
    return () => {
      current = false
    }
  }, [isMain, mainPath, projectSnapshot])

  const files = useMemo(
    () => (fileTreeData ? filesIn(fileTreeData) : []),
    [fileTreeData]
  )
  const folders = useMemo(
    () => (main ? graphicsFolders(main, mainPath) : []),
    [main, mainPath]
  )
  const named = target
    ? findPath(target.name, files, [folderOf(mainPath), ...folders])
    : null
  const pictures = useMemo<ProjectPicture[]>(
    () =>
      files.filter(isPhoto).map(path => ({
        path,
        name: path.slice(folderOf(path).length),
        url: previewByPath(path)?.url ?? null,
      })),
    [files, previewByPath]
  )

  const save = useCallback(
    async (
      file: Blob,
      extension: 'jpg' | 'png',
      picture: ProjectPicture,
      use: boolean,
      change: Change
    ): Promise<Saved> => {
      const folder =
        fileTreeData && folderAt(fileTreeData, folderOf(picture.path))
      if (!folder) throw new Error('no folder for the picture')
      const name = await savePicture(
        projectId,
        folder,
        file,
        picture.name,
        extension
      )
      const path = folderOf(picture.path) + name
      if (!use) return { path, used: null }
      if (target) {
        // one that is named through its own folder stays so
        const isSame = picture.path === named
        const written = isSame
          ? name
          : latexPath(path, mainPath, folders, other => files.includes(other))
        return {
          path,
          used: replaceInclude(view, target, written, { ...change, isSame }),
        }
      }
      return {
        path,
        used: insertFigure(
          view,
          latexPath(path, mainPath, folders, other => files.includes(other))
        ),
      }
    },
    [fileTreeData, files, folders, mainPath, named, projectId, target, view]
  )

  // the tree is there before the editor is
  if (!fileTreeData) return null
  return (
    <PictureModal
      pictures={pictures}
      named={pictures.find(({ path }) => path === named) ?? null}
      isLooking={target !== null && named === null && main === null}
      target={target}
      onSave={save}
      onClose={onClose}
    />
  )
}
