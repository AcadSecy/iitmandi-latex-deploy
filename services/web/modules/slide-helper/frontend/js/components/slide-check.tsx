import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CaretRight,
  CheckCircle,
  Code,
  Image,
  ListBullets,
  TextAa,
  TextAlignLeft,
  TextT,
  Warning,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import {
  pauser,
  readProjectFiles,
} from '../../../../project-map/frontend/js/project-files'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import { readCompile } from '../../../../submit-check/frontend/js/compile-facts'
import {
  DocumentText,
  readText,
} from '../../../../submit-check/frontend/js/document-text'
import { checkSlides, Finding, FindingKind } from '../check-slides'

const ICONS: Record<FindingKind, typeof Warning> = {
  overflow: Warning,
  words: TextAlignLeft,
  items: ListBullets,
  code: Code,
  tiny: TextAa,
  picture: Image,
  title: TextT,
}

/** What could be better on the slides, with a way to each place */
export default function SlideCheck({
  mainPath,
  onClose,
}: {
  mainPath: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { projectSnapshot } = useProjectContext()
  const { openDocWithId, openDocs } = useEditorManagerContext()
  const { findEntityByPath } = useFileTreePathContext()
  const {
    compiling,
    error,
    lastCompileOptions,
    logEntries,
    pdfFile,
    rawLog,
    startCompile,
    stoppedOnFirstError,
    uncompiled,
  } = useDetachCompileContext()
  const [document, setDocument] = useState<DocumentText | null>(null)
  const [hasFailed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  const inputs = useRef({ openDocs, projectSnapshot })
  useEffect(() => {
    const { openDocs, projectSnapshot } = inputs.current
    const controller = new AbortController()
    const { signal } = controller
    setFailed(false)
    const read = async () => {
      // what was typed a moment ago counts too
      await openDocs.awaitBufferedOps(AbortSignal.timeout(5000)).catch(() => {})
      const files = await readProjectFiles(projectSnapshot)
      return await readText(files, mainPath, pauser(), signal)
    }
    read().then(
      document => {
        if (signal.aborted) return
        if (document) setDocument(document)
        else setFailed(true)
      },
      error => {
        if (signal.aborted) return
        debugConsole.error(error)
        setFailed(true)
      }
    )
    return () => controller.abort()
    // after a compile the text may be another one
  }, [attempt, logEntries, mainPath])

  const exists = useCallback(
    (path: string) => findEntityByPath(path)?.type === 'doc',
    [findEntityByPath]
  )
  const compiledPath = lastCompileOptions?.rootResourcePath
  const facts = useMemo(
    () =>
      readCompile({
        compiling,
        hasPdf: Boolean(pdfFile),
        isPartial: Boolean(pdfFile?.partial),
        uncompiled,
        error,
        stoppedOnFirstError,
        includeOnly: lastCompileOptions?.includeOnly,
        draft: lastCompileOptions?.draft,
        rawLog,
        logEntries,
        rootPath: mainPath,
        exists,
      }),
    [
      compiling,
      error,
      exists,
      lastCompileOptions,
      logEntries,
      mainPath,
      pdfFile,
      rawLog,
      stoppedOnFirstError,
      uncompiled,
    ]
  )
  const knowsLog =
    facts.pdf === 'ready' && (!compiledPath || compiledPath === mainPath)
  const slides = useMemo(
    () => document && checkSlides(document, knowsLog ? facts.tall : []),
    [document, facts, knowsLog]
  )

  const openPlace = (place: Place) => {
    const found = findEntityByPath(place.path)
    if (found?.type !== 'doc') return
    onClose()
    openDocWithId(found.entity._id, { gotoLine: place.line, gotoColumn: 0 })
  }

  const textOf = ({ kind, count }: Finding): [string, string] => {
    switch (kind) {
      case 'overflow':
        return [
          t('slide_helper_overflow', { count }),
          t('slide_helper_overflow_help'),
        ]
      case 'words':
        return [
          t('slide_helper_many_words', { count }),
          t('slide_helper_many_words_help'),
        ]
      case 'items':
        return [
          t('slide_helper_many_points', { count }),
          t('slide_helper_many_points_help'),
        ]
      case 'code':
        return [
          t('slide_helper_long_code', { count }),
          t('slide_helper_long_code_help'),
        ]
      case 'tiny':
        return [t('slide_helper_tiny'), t('slide_helper_tiny_help')]
      case 'picture':
        return [t('slide_helper_unsized'), t('slide_helper_unsized_help')]
      default:
        return [t('slide_helper_untitled'), t('slide_helper_untitled_help')]
    }
  }

  if (hasFailed) {
    return (
      <div className="slide-helper-message" role="alert">
        <p>{t('slide_helper_failed')}</p>
        <OLButton
          variant="secondary"
          onClick={() => setAttempt(attempt => attempt + 1)}
        >
          {t('slide_helper_again')}
        </OLButton>
      </div>
    )
  }
  if (!slides) {
    return (
      <div className="slide-helper-message" role="status">
        <OLSpinner size="lg" />
        <p>{t('slide_helper_reading')}</p>
      </div>
    )
  }
  if (slides.length === 0) {
    return (
      <div className="slide-helper-message" role="status">
        <p>{t('slide_helper_no_slides')}</p>
      </div>
    )
  }

  const toSee = slides.filter(({ findings }) => findings.length > 0)
  return (
    <div className="slide-helper-check">
      <div className="slide-helper-summary" role="status">
        {toSee.length === 0 && (
          <CheckCircle size={32} weight="duotone" aria-hidden />
        )}
        <div>
          <strong>
            {toSee.length === 0
              ? t('slide_helper_all_fine', { count: slides.length })
              : t('slide_helper_to_see', {
                  count: toSee.length,
                  all: slides.length,
                })}
          </strong>
          {!knowsLog && (
            <span className="slide-helper-log-note">
              {facts.pdf === 'making'
                ? t('slide_helper_log_making')
                : t('slide_helper_log_old')}{' '}
              {facts.pdf !== 'making' && (
                <OLButton
                  variant="secondary"
                  size="sm"
                  disabled={compiling}
                  onClick={() => startCompile()}
                >
                  {t('slide_helper_compile')}
                </OLButton>
              )}
            </span>
          )}
        </div>
      </div>

      <div
        className="slide-helper-strip"
        role="group"
        aria-label={t('slide_helper_strip')}
      >
        {slides.map(({ number, title, words, findings, place }) => (
          <button
            key={number}
            type="button"
            data-warn={findings.length > 0 || undefined}
            title={t('slide_helper_strip_slide', {
              number,
              title: title || t('slide_helper_without_title'),
              count: words,
            })}
            aria-label={t('slide_helper_strip_slide', {
              number,
              title: title || t('slide_helper_without_title'),
              count: words,
            })}
            onClick={() => openPlace(place)}
          >
            <span>
              <i
                style={{ height: `${Math.min(100, Math.round(words / 0.9))}%` }}
              />
            </span>
            {number}
          </button>
        ))}
      </div>
      <p className="slide-helper-hint">{t('slide_helper_strip_help')}</p>

      <ol className="slide-helper-findings">
        {toSee.map(({ number, title, findings }) => (
          <li key={number}>
            <h3>
              {t('slide_helper_slide', { number })}
              {title && <span> {title}</span>}
            </h3>
            <ul>
              {findings.map((finding, index) => {
                const Icon = ICONS[finding.kind]
                const [name, help] = textOf(finding)
                return (
                  <li key={index}>
                    <button
                      type="button"
                      onClick={() => openPlace(finding.place)}
                    >
                      <Icon
                        aria-hidden
                        size={20}
                        weight={
                          finding.kind === 'overflow' ? 'fill' : 'regular'
                        }
                        data-kind={finding.kind}
                      />
                      <span>
                        <b>{name}</b>
                        <small>{help}</small>
                      </span>
                      <CaretRight aria-hidden />
                    </button>
                  </li>
                )
              })}
            </ul>
          </li>
        ))}
      </ol>
    </div>
  )
}
