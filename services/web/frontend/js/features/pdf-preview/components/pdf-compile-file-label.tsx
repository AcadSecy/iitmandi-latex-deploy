import { memo, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import { useProjectContext } from '@/shared/context/project-context'
import { useUserContext } from '@/shared/context/user-context'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useRootDoc } from '@/shared/hooks/use-root-doc'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import {
  chapterFilePath,
  fileBaseName,
  shortenFileName,
} from '../util/compile-file-name'

// Names the file that Recompile compiles: the main document, or the chapter
// chosen in "Compile one chapter". It follows the main document setting and
// the chapter choice as they change, so a wrong main document shows at once.
function PdfCompileFileLabel() {
  const { t } = useTranslation()
  const { projectId, project } = useProjectContext()
  const { id: userId } = useUserContext()
  const { compiling } = useCompileContext()
  const getRootDocInfo = useRootDoc()
  const { pathInFolder } = useFileTreePathContext()

  // the same key as local-compile-context.tsx, which sends this chapter with
  // each compile, and modules/chapter-compile, which sets it
  const [chapter] = usePersistedState<string>(
    `chapter_compile:${userId}:${projectId}`,
    '',
    { listen: true }
  )

  // the compile's own rule: an open document with \documentclass that is not
  // the main document is compiled in its place, and then without the chapter.
  // Worked out again when the open document changes or a compile starts, as
  // reading the document on every edit would be too slow.
  const root = useMemo(
    () => getRootDocInfo(),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [getRootDocInfo, compiling]
  )
  // the compile falls back to the name main.tex when it cannot find the path;
  // the label stays hidden rather than guess
  const rootDocPath = root.rootDocId ? pathInFolder(root.rootDocId) : null
  if (!rootDocPath) {
    return null
  }

  const openStandalone = root.rootDocId !== project?.rootDocId
  const chapterShown = chapter && !openStandalone ? chapter : ''
  const path = chapterShown
    ? chapterFilePath(rootDocPath, chapterShown)
    : rootDocPath

  return (
    <span
      className="toolbar-pdf-compile-file d-none d-md-inline-flex"
      title={path}
      data-testid="pdf-compile-file"
    >
      <MaterialIcon
        type={chapterShown ? 'menu_book' : 'description'}
        accessibilityLabel={
          chapterShown ? t('chapter_compiled_on_its_own') : t('main_document')
        }
      />
      <span className="text-truncate">
        {shortenFileName(fileBaseName(path))}
      </span>
    </span>
  )
}

export default memo(PdfCompileFileLabel)
