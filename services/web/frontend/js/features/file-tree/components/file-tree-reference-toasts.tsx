import { useTranslation } from 'react-i18next'
import { GlobalToastGeneratorEntry } from '@/features/ide-react/components/global-toasts'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import OLButton from '@/shared/components/ol/ol-button'
import type { FileReferenceMatch } from '../util/find-file-references'

const FILE_REFERENCE_WARNING_KEY = 'file-tree:reference-warning'
const MAX_SHOWN_REFERENCES = 3

export type FileReferenceWarningDetail = {
  oldPath: string
  newPath: string
  references: FileReferenceMatch[]
}

const FileReferenceWarningToast = ({
  oldPath,
  newPath,
  references,
}: FileReferenceWarningDetail) => {
  const { t } = useTranslation()
  const { openDocWithId } = useEditorManagerContext()

  if (references.length === 0) {
    return null
  }

  const openReference = (reference: FileReferenceMatch) => {
    void openDocWithId(reference.docId, { gotoLine: reference.line })
  }

  if (references.length === 1) {
    const ref = references[0]
    return (
      <div style={{ overflowWrap: 'anywhere' }}>
        <p>
          {t('file_reference_warning_single', {
            oldPath,
            newPath,
            fileName: ref.path,
            line: ref.line,
          })}
        </p>
        <OLButton
          size="sm"
          variant="secondary"
          onClick={() => openReference(ref)}
          aria-label={t('file_reference_open_file_aria', {
            fileName: ref.path,
            line: ref.line,
          })}
        >
          {t('file_reference_open_file')}
        </OLButton>
      </div>
    )
  }

  const visibleReferences = references.slice(0, MAX_SHOWN_REFERENCES)
  const hiddenCount = references.length - visibleReferences.length

  return (
    <div style={{ overflowWrap: 'anywhere' }}>
      <p>
        {t('file_reference_warning_multiple', {
          oldPath,
          newPath,
        })}
      </p>
      <ul className="list-unstyled mb-0">
        {visibleReferences.map(ref => (
          <li
            key={`${ref.docId}:${ref.line}`}
            className="d-flex align-items-center justify-content-between gap-2 mb-1"
          >
            <span>
              {ref.path} ({ref.line})
            </span>
            <OLButton
              size="sm"
              variant="secondary"
              className="flex-shrink-0"
              onClick={() => openReference(ref)}
              aria-label={t('file_reference_open_file_aria', {
                fileName: ref.path,
                line: ref.line,
              })}
            >
              {t('file_reference_open_file')}
            </OLButton>
          </li>
        ))}
      </ul>
      {hiddenCount > 0 && (
        <p className="mt-1 mb-0">
          {t('file_reference_warning_more', { count: hiddenCount })}
        </p>
      )}
    </div>
  )
}

const generators: GlobalToastGeneratorEntry[] = [
  {
    key: FILE_REFERENCE_WARNING_KEY,
    generator: ({
      oldPath,
      newPath,
      references,
    }: Partial<FileReferenceWarningDetail>) => ({
      content: (
        <FileReferenceWarningToast
          oldPath={oldPath ?? ''}
          newPath={newPath ?? ''}
          references={Array.isArray(references) ? references : []}
        />
      ),
      type: 'warning',
      autoHide: false,
      isDismissible: true,
    }),
  },
]

export default generators

export const showFileReferenceWarningToast = (
  detail: FileReferenceWarningDetail
) =>
  window.dispatchEvent(
    new CustomEvent('ide:show-toast', {
      detail: {
        key: FILE_REFERENCE_WARNING_KEY,
        ...detail,
      },
    })
  )
