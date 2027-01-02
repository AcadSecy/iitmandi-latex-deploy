import BlankProjectModal from './blank-project-modal'
import ExampleProjectModal from './example-project-modal'
import ImportFromOverleafModal from './import-from-overleaf-modal'
import importOverleafModules from '../../../../../macros/import-overleaf-module.macro'
import { JSXElementConstructor, lazy, Suspense, useCallback } from 'react'
import getMeta from '@/utils/meta'
import { Nullable } from '../../../../../../types/utils'
import { FullSizeLoadingSpinner } from '@/shared/components/loading-spinner'
import { useLocation } from '@/shared/hooks/use-location'
import { retryImport } from '@/utils/retry-import'
import { Tag } from '../../../../../../app/src/Features/Tags/types'

const UploadProjectModal = lazy(() =>
  retryImport(() => import('./upload-project-modal'))
)
const ImportDocumentModal = lazy(() =>
  retryImport(() => import('./import-document-modal'))
)
const WordImportModal = lazy(() =>
  retryImport(
    () =>
      import('@modules/word-import/frontend/js/components/word-import-modal')
  )
)

export type NewProjectButtonModalVariant =
  | 'blank_project'
  | 'example_project'
  | 'upload_project'
  | 'import_from_overleaf'
  | 'import_from_github'
  | 'import_docx'
  | 'import_markdown'
  | 'conversion_pilot'
  | 'pdf_to_word'

type NewProjectButtonModalProps = {
  modal: Nullable<NewProjectButtonModalVariant>
  onHide: () => void
  initialTags?: Tag[]
}

function NewProjectButtonModal({
  modal,
  onHide,
  initialTags,
}: NewProjectButtonModalProps) {
  const [importProjectFromGithubModalWrapper] = importOverleafModules(
    'importProjectFromGithubModalWrapper'
  )
  const ImportProjectFromGithubModalWrapper: JSXElementConstructor<{
    onHide: () => void
  }> = importProjectFromGithubModalWrapper?.import.default

  const [newProjectConversionModal] = importOverleafModules(
    'newProjectConversionModal'
  )
  const ConversionModal: JSXElementConstructor<{
    onHide: () => void
    openProject: (projectId: string) => void
    target?: 'latex' | 'word'
  }> = newProjectConversionModal?.import.default

  const location = useLocation()

  const openProject = useCallback(
    (projectId: string, convertedFrom?: string) => {
      const url = convertedFrom
        ? `/project/${projectId}?converted-from=${convertedFrom}`
        : `/project/${projectId}`

      location.assign(url)
    },
    [location]
  )

  switch (modal) {
    case 'blank_project':
      return <BlankProjectModal onHide={onHide} initialTags={initialTags} />
    case 'example_project':
      return <ExampleProjectModal onHide={onHide} initialTags={initialTags} />
    case 'upload_project':
      return (
        <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
          <UploadProjectModal onHide={onHide} openProject={openProject} />
        </Suspense>
      )
    case 'import_from_overleaf':
      return (
        <ImportFromOverleafModal onHide={onHide} openProject={openProject} />
      )
    case 'import_docx':
      return getMeta('ol-ExposedSettings').wordImport ? (
        <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
          <WordImportModal onHide={onHide} openProject={openProject} />
        </Suspense>
      ) : (
        <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
          <ImportDocumentModal
            type="docx"
            onHide={onHide}
            openProject={openProject}
          />
        </Suspense>
      )
    case 'import_markdown':
      return (
        <Suspense fallback={<FullSizeLoadingSpinner delay={500} />}>
          <ImportDocumentModal
            type="markdown"
            onHide={onHide}
            openProject={openProject}
          />
        </Suspense>
      )
    case 'import_from_github':
      return <ImportProjectFromGithubModalWrapper onHide={onHide} />
    case 'conversion_pilot':
      return ConversionModal ? (
        <ConversionModal onHide={onHide} openProject={openProject} />
      ) : null
    case 'pdf_to_word':
      return ConversionModal ? (
        <ConversionModal
          onHide={onHide}
          openProject={openProject}
          target="word"
        />
      ) : null
    default:
      return null
  }
}

export default NewProjectButtonModal
