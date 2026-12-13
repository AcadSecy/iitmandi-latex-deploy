import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import { useProjectContext } from '@/shared/context/project-context'
import { useUserContext } from '@/shared/context/user-context'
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
  const { pathInFolder } = useFileTreePathContext()

  // the same key as local-compile-context.tsx, which sends this chapter with
  // each compile, and modules/chapter-compile, which sets it
  const [chapter] = usePersistedState<string>(
    `chapter_compile:${userId}:${projectId}`,
    '',
    { listen: true }
  )

  const rootDocId = project?.rootDocId
  const rootDocPath = rootDocId ? pathInFolder(rootDocId) : null
  if (!rootDocPath) {
    return null
  }

  const path = chapter ? chapterFilePath(rootDocPath, chapter) : rootDocPath

  return (
    <span
      className="toolbar-pdf-compile-file d-none d-md-inline-flex"
      title={path}
      data-testid="pdf-compile-file"
    >
      <MaterialIcon
        type={chapter ? 'menu_book' : 'description'}
        accessibilityLabel={
          chapter ? t('chapter_compiled_on_its_own') : t('main_document')
        }
      />
      <span className="text-truncate">
        {shortenFileName(fileBaseName(path))}
      </span>
    </span>
  )
}

export default memo(PdfCompileFileLabel)
