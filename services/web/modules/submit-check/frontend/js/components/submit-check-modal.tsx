import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowClockwise, Eye } from '@phosphor-icons/react'
import { debugConsole } from '@/utils/debugging'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import OLButton from '@/shared/components/ol/ol-button'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import { readCompile, type CompileInput } from '../compile-facts'
import { findFindings, summarise, type Limits } from '../findings'
import type { Report } from '../read-report'
import { recall, remember } from '../remembered'
import AboutDocument from './about-document'
import FindingList from './finding-list'
import ResultHeader from './result-header'
import '../../stylesheets/submit-check.scss'

export type SubmitCheckModalProps = {
  projectId: string
  /** null when the project has no main file */
  load: (signal: AbortSignal) => Promise<Report | null>
  compile: Omit<CompileInput, 'rootPath'>
  compiledPath?: string
  onCompile: () => void
  openPlace: (place: Place, left: number) => void
  onClose: () => void
}

export default function SubmitCheckModal({
  projectId,
  load,
  compile,
  compiledPath,
  onCompile,
  openPlace,
  onClose,
}: SubmitCheckModalProps) {
  const { t } = useTranslation()
  const [report, setReport] = useState<Report | null | undefined>()
  const [reading, setReading] = useState(true)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [memory, setMemory] = useState(() => recall(projectId))
  const [before] = useState(memory.last)

  // Read when the window opens, and again when a new PDF has been made
  const loadRef = useRef(load)
  loadRef.current = load
  const { logEntries } = compile
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    setReading(true)
    setFailed(false)
    loadRef.current(signal).then(
      result => {
        if (signal.aborted) return
        setReport(result)
        setReading(false)
      },
      error => {
        if (signal.aborted) return
        debugConsole.error(error)
        setFailed(true)
        setReading(false)
      }
    )
    return () => controller.abort()
  }, [attempt, logEntries])

  const rootPath = compiledPath || report?.rootPath || ''
  const {
    compiling,
    draft,
    error,
    exists,
    hasPdf,
    includeOnly,
    isPartial,
    rawLog,
    stoppedOnFirstError,
    uncompiled,
  } = compile
  const facts = useMemo(
    () =>
      readCompile({
        compiling,
        draft,
        error,
        exists,
        hasPdf,
        includeOnly,
        isPartial,
        logEntries,
        rawLog,
        rootPath,
        stoppedOnFirstError,
        uncompiled,
      }),
    [
      compiling,
      draft,
      error,
      exists,
      hasPdf,
      includeOnly,
      isPartial,
      logEntries,
      rawLog,
      rootPath,
      stoppedOnFirstError,
      uncompiled,
    ]
  )
  const result = useMemo(
    () =>
      report && !report.isEmpty
        ? findFindings(report, facts, memory.limits)
        : null,
    [facts, memory.limits, report]
  )
  const summary = useMemo(
    () => result && summarise(result, new Set(memory.fine)),
    [memory.fine, result]
  )

  const openCount = summary?.open.length
  useEffect(() => {
    if (openCount == null || reading || compiling) return
    remember(projectId, () => ({ last: openCount }))
  }, [compiling, openCount, projectId, reading])

  const setFine = (id: string, isFine: boolean) =>
    setMemory(
      remember(projectId, ({ fine }) => {
        const others = fine.filter(other => other !== id)
        return { fine: isFine ? [...others, id] : others }
      })
    )
  const setLimits = (change: Partial<Limits>) =>
    setMemory(
      remember(projectId, ({ limits }) => ({
        limits: { ...limits, ...change },
      }))
    )

  const isReady = report && result && summary

  return (
    <OLModal
      show
      themed
      size="lg"
      scrollable
      onHide={onClose}
      id="submit-check-modal"
      dialogClassName="submit-check-dialog"
    >
      <OLModalHeader>
        <OLModalTitle>{t('submit_check')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="submit-check">
        {failed && (
          <Notification
            type="error"
            content={t('submit_check_failed')}
            action={
              <OLButton
                variant="secondary"
                size="sm"
                onClick={() => setAttempt(attempt + 1)}
              >
                {t('submit_check_again')}
              </OLButton>
            }
          />
        )}
        {report === undefined ? (
          !failed && (
            <div className="submit-check-loading">
              <LoadingSpinner loadingText={t('submit_check_reading')} />
            </div>
          )
        ) : !isReady ? (
          <div className="submit-check-nothing">
            <h3>
              {report
                ? t('submit_check_empty_title')
                : t('submit_check_no_main_title')}
            </h3>
            <p>
              {report
                ? t('submit_check_empty_text')
                : t('submit_check_no_main_text')}
            </p>
          </div>
        ) : (
          <>
            <ResultHeader
              summary={summary}
              before={before}
              making={facts.pdf === 'making'}
            />
            <AboutDocument
              report={report}
              pages={facts.pages}
              limits={memory.limits}
              onChange={setLimits}
            />
            <FindingList
              result={result}
              summary={summary}
              compiling={compiling}
              onCompile={onCompile}
              onOpen={place => openPlace(place, summary.open.length)}
              onFine={setFine}
            />
          </>
        )}
      </OLModalBody>
      <OLModalFooter className="submit-check-footer">
        <p>
          <Eye aria-hidden size={18} />
          {t('submit_check_read_only')}
        </p>
        <OLButton
          variant="secondary"
          leadingIcon={<ArrowClockwise aria-hidden />}
          disabled={reading}
          onClick={() => setAttempt(attempt + 1)}
        >
          {t('submit_check_again')}
        </OLButton>
        <OLButton variant="primary" onClick={onClose}>
          {t('close')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}
