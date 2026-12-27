import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import MaterialIcon from '@/shared/components/material-icon'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import { useLocation } from '@/shared/hooks/use-location'
import { COMPILER_NAMES } from '@/shared/utils/compiler-names'
import { maxUploadSizeInMB } from '@/shared/utils/upload-refusal'
import getMeta from '@/utils/meta'
import {
  ImportFailure,
  ImportResult,
  importProjectZips,
} from '../../util/import-project-zips'
import { ProjectZip } from '../../util/project-zips'
import ImportProjectsShare from './import-projects-share'

type ImportProjectsModalProps = {
  file: Blob
  zips: ProjectZip[]
  copyZips?: ReadonlySet<ProjectZip>
  onHide: () => void
}

// Creates a project from each .zip in a download of several projects, one
// after the other, and shows how each one went in a box of its own.
function ImportProjectsModal({
  file,
  zips,
  copyZips,
  onHide,
}: ImportProjectsModalProps) {
  const { t } = useTranslation()
  const themed = useFeatureFlag('themed-modals')
  const location = useLocation()
  const [results, setResults] = useState<ImportResult[]>(() =>
    zips.map(() => ({ status: 'waiting' }))
  )

  const [sendingInvites, setSendingInvites] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    importProjectZips(
      file,
      zips,
      (index, result) =>
        setResults(current =>
          current.map((previous, i) => (i === index ? result : previous))
        ),
      controller.signal,
      copyZips
    )
    return () => controller.abort()
  }, [file, zips, copyZips])

  const createdProjects = useMemo(
    () =>
      results.flatMap((result, index) =>
        result.status === 'created'
          ? [{ id: result.projectId, name: zips[index].name }]
          : []
      ),
    [results, zips]
  )
  const createdCount = createdProjects.length
  const finished = results.every(
    result => 'projectId' in result || result.status === 'failed'
  )
  const settledCount = results.filter(
    result =>
      result.status === 'unchanged' ||
      result.status === 'failed' ||
      (result.status === 'created' && typeof result.check === 'object')
  ).length
  const checking = results.some(
    result =>
      result.status === 'created' &&
      (!result.check || result.check === 'running')
  )

  const handleHide = () => {
    if (sendingInvites) return
    // The project list is loaded with the page. A project whose upload is
    // cancelled may still be created.
    if (
      results.some(
        ({ status }) => status === 'created' || status === 'importing'
      )
    ) {
      location.reload()
    }
    onHide()
  }

  const failureText = (failure: ImportFailure) => {
    switch (failure) {
      case 'invalid-zip':
        return t('invalid_zip_file')
      case 'not-logged-in':
        return t('session_ended')
      case 'upload-blocked-by-network':
        return t('upload_blocked_by_network_filter')
      case 'upload-too-large':
        return t('upload_too_large_max_size', {
          size: maxUploadSizeInMB(getMeta('ol-ExposedSettings').maxUploadSize),
        })
      case 'rate-limit-hit':
        return t('too_many_requests')
      case 'upload-failed':
        return t('upload_failed')
    }
  }

  const resultText = (result: ImportResult) => {
    switch (result.status) {
      case 'waiting':
        return t('import_projects_waiting')
      case 'importing':
        return t('importing')
      case 'rate-limited':
        return t('import_projects_rate_limited')
      case 'created':
        return t('created')
      case 'unchanged':
        return t('import_from_overleaf_unchanged')
      case 'failed':
        return result.message ?? failureText(result.failure)
    }
  }

  const checkTexts = (result: ImportResult) => {
    if (result.status !== 'created') return []
    const { mainFile, check } = result
    const texts = []
    if (mainFile) {
      texts.push(t('import_from_overleaf_main_file', { file: mainFile }))
    }
    if (check === 'running') texts.push(t('import_from_overleaf_compiling'))
    if (!check || check === 'running') return texts
    if (check.compile === 'unknown') {
      return [...texts, t('import_from_overleaf_compile_unknown')]
    }
    const compiler = check.compiler ?? result.compiler
    if (compiler) {
      texts.push(
        t('import_from_overleaf_compiler', {
          compiler: COMPILER_NAMES[compiler] ?? compiler,
        })
      )
    }
    texts.push(
      check.compile === 'success'
        ? t('import_from_overleaf_compile_success')
        : t('import_from_overleaf_compile_failure')
    )
    if (check.missingFonts.length > 0) {
      texts.push(
        t('import_from_overleaf_missing_fonts', {
          fonts: check.missingFonts.join(', '),
        })
      )
    }
    return texts
  }

  return (
    <OLModal
      show
      animation
      onHide={handleHide}
      id="import-projects-modal"
      size="lg"
      backdrop="static"
      keyboard={finished && !sendingInvites}
      themed={themed}
    >
      <OLModalHeader>
        <OLModalTitle>{t('import_projects_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <p>
          {t('import_projects_summary', {
            created: createdCount,
            total: zips.length,
          })}
        </p>
        {finished ? null : <p>{t('import_projects_keep_open')}</p>}
        {finished && checking ? (
          <p>{t('import_from_overleaf_checking')}</p>
        ) : null}
        <progress
          className="import-projects-progress"
          value={settledCount}
          max={results.length}
          aria-label={t('import_projects_title')}
        />
        <ul className="import-projects-list" role="list" aria-live="polite">
          {results.map((result, index) => (
            // Two projects can have the same name
            <li
              key={index}
              aria-atomic="true"
              className={`import-projects-item text-break${result.status === 'waiting' ? ' import-projects-item-waiting' : ''}`}
            >
              <ResultIcon result={result} />
              <div className="import-projects-item-text">
                {'projectId' in result ? (
                  <a
                    href={`/project/${result.projectId}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    translate="no"
                  >
                    {zips[index].name}
                  </a>
                ) : (
                  <strong translate="no">{zips[index].name}</strong>
                )}
                <div
                  className={
                    result.status === 'failed' ? 'text-danger' : undefined
                  }
                >
                  {resultText(result)}
                </div>
                {checkTexts(result).map(text => (
                  <div key={text}>{text}</div>
                ))}
              </div>
            </li>
          ))}
        </ul>
        {finished && createdCount > 0 && (
          <ImportProjectsShare
            createdProjects={createdProjects}
            onSendingChange={setSendingInvites}
          />
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton
          variant={finished ? 'primary' : 'secondary'}
          disabled={sendingInvites}
          onClick={handleHide}
        >
          {finished ? t('done') : t('cancel')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

function ResultIcon({ result }: { result: ImportResult }) {
  if (result.status === 'waiting') {
    return <MaterialIcon type="hourglass_empty" />
  }
  if (result.status === 'failed') {
    return (
      <MaterialIcon type="error" className="import-projects-icon-problem" />
    )
  }
  if (result.status === 'unchanged') return <MaterialIcon type="info" />
  if (result.status === 'created' && typeof result.check === 'object') {
    const { compile, missingFonts } = result.check
    return compile === 'success' && missingFonts.length === 0 ? (
      <MaterialIcon type="check_circle" className="import-projects-icon-done" />
    ) : (
      <MaterialIcon type="warning" className="import-projects-icon-problem" />
    )
  }
  return <OLSpinner size="sm" />
}

export default ImportProjectsModal
