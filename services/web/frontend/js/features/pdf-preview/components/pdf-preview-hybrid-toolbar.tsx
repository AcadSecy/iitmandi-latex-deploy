import { useLayoutContext } from '@/shared/context/layout-context'
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import classNames from 'classnames'
import { useTranslation } from 'react-i18next'
import OLButtonToolbar from '@/shared/components/ol/ol-button-toolbar'
import { useResizeObserver } from '@/shared/hooks/use-resize-observer'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import PdfCompileButton from '@/features/pdf-preview/components/pdf-compile-button'
import PdfCompileFileLabel from '@/features/pdf-preview/components/pdf-compile-file-label'
import PdfCompileTime from '@/features/pdf-preview/components/pdf-compile-time'
import PdfHybridDownloadButton from '@/features/pdf-preview/components/pdf-hybrid-download-button'
import { DetachedSynctexControl } from '@/features/pdf-preview/components/detach-synctex-control'
import SwitchToEditorButton from '@/features/pdf-preview/components/switch-to-editor-button'
import PdfHybridLogsButton from '@/features/pdf-preview/components/pdf-hybrid-logs-button'
import PdfPreviewHybridToolbarOrphanRefreshInner from './pdf-preview-hybrid-toolbar-orphan-refresh-inner'
import PdfPreviewHybridToolbarConnectingInner from './pdf-preview-hybrid-toolbar-connecting-inner'
import PdfToolbarOverflowMenu from './pdf-toolbar-overflow-menu'
import { usePdfToolbarContext } from './pdf-preview-provider'
import useDetachedOrphanDetection from '../hooks/use-detached-orphan-detection'
import { useFeatureFlag } from '@/shared/context/split-test-context'
import {
  PdfToolbarLayoutStep,
  PdfToolbarMode,
  PdfToolbarRequiredWidths,
  pdfToolbarStepToMode,
  resolvePdfToolbarLayoutStep,
  stepDownPdfToolbarLayout,
} from '../util/pdf-toolbar-layout'

function PdfPreviewHybridToolbar() {
  const { t, i18n } = useTranslation()
  const orphanState = useDetachedOrphanDetection()
  const { focusMode, pdfLayout, detachRole, detachIsLinked } =
    useLayoutContext()
  const { draft, showLogs, logEntries } = useCompileContext()
  const {
    toolbarMode: contextToolbarMode,
    useSmallControls: contextUseSmallControls,
    setToolbarMode,
    setUseSmallControls,
    setControlsContainer,
  } = usePdfToolbarContext()

  // Start narrow so the first paint before measurement never overlaps controls.
  const [layoutStep, setLayoutStep] = useState<PdfToolbarLayoutStep>('narrow')
  const layoutStepRef = useRef<PdfToolbarLayoutStep | null>(null)
  const requiredWidthsRef = useRef<PdfToolbarRequiredWidths>({})
  const toolbarNodeRef = useRef<HTMLDivElement | null>(null)
  const toolbarMode = pdfToolbarStepToMode(layoutStep)
  const useSmallControls = layoutStep !== 'full-wide'
  const isLayoutSynced =
    layoutStepRef.current === layoutStep &&
    contextToolbarMode === toolbarMode &&
    contextUseSmallControls === useSmallControls
  const isLayoutSyncedRef = useRef(isLayoutSynced)
  isLayoutSyncedRef.current = isLayoutSynced

  const debugTimer =
    new URLSearchParams(window.location.search).get('compile-timer') === 'true'
  const showCompileTimer = useFeatureFlag('show-compile-timer') || debugTimer
  const showSwitchToEditor =
    !focusMode && !detachRole && pdfLayout !== 'sideBySide'
  const showDetachedSynctex = detachRole === 'detached' && detachIsLinked
  const isOrphanView = orphanState === 'orphan' || orphanState === 'connecting'

  const layoutOptions = useMemo(
    () => ({ showCompileTimer, showSwitchToEditor, showDetachedSynctex }),
    [showCompileTimer, showSwitchToEditor, showDetachedSynctex]
  )

  const updateLayoutForWidth = useCallback((): boolean => {
    const el = toolbarNodeRef.current
    if (!el || isOrphanView) {
      return false
    }
    const width = el.clientWidth
    if (width <= 0) {
      return false
    }
    const nextStep = resolvePdfToolbarLayoutStep({
      currentStep: layoutStepRef.current,
      width,
      requiredWidths: requiredWidthsRef.current,
      options: layoutOptions,
    })
    if (nextStep !== layoutStepRef.current) {
      layoutStepRef.current = nextStep
      isLayoutSyncedRef.current = false
      setLayoutStep(nextStep)
      return true
    }
    return false
  }, [isOrphanView, layoutOptions])

  const checkOverflow = useCallback(() => {
    const el = toolbarNodeRef.current
    if (!el || isOrphanView || !isLayoutSyncedRef.current) {
      return
    }
    const width = el.clientWidth
    if (width <= 0) {
      return
    }
    const currentStep = layoutStepRef.current
    if (currentStep && currentStep !== 'narrow' && el.scrollWidth > width) {
      const needed = Math.ceil(el.scrollWidth)
      const prevNeeded = requiredWidthsRef.current[currentStep] ?? 0
      if (needed > prevNeeded) {
        requiredWidthsRef.current = {
          ...requiredWidthsRef.current,
          [currentStep]: needed,
        }
      }
      const nextStep = stepDownPdfToolbarLayout(currentStep)
      if (nextStep !== currentStep) {
        layoutStepRef.current = nextStep
        isLayoutSyncedRef.current = false
        setLayoutStep(nextStep)
      }
    }
  }, [isOrphanView])

  const handleResize = useCallback(() => {
    if (!updateLayoutForWidth()) {
      checkOverflow()
    }
  }, [updateLayoutForWidth, checkOverflow])

  const { elementRef: observeToolbar } = useResizeObserver(handleResize)
  const { elementRef: observeControls } = useResizeObserver(checkOverflow)

  const setToolbarRef = useCallback(
    (element: HTMLDivElement | null) => {
      toolbarNodeRef.current = element
      observeToolbar(element)
    },
    [observeToolbar]
  )

  const handleControlsContainerRef = useCallback(
    (element: HTMLDivElement | null) => {
      setControlsContainer(element)
      observeControls(element)
    },
    [observeControls, setControlsContainer]
  )

  // Clear cached overflow measurements whenever the toolbar's content set or
  // language changes so freed space can restore wider controls, and immediately
  // check overflow so newly added badges (like Draft) step down before paint.
  const language = i18n.language
  useLayoutEffect(() => {
    requiredWidthsRef.current = {}
    if (!updateLayoutForWidth()) {
      checkOverflow()
    }
  }, [
    draft,
    showLogs,
    showCompileTimer,
    showSwitchToEditor,
    showDetachedSynctex,
    language,
    isOrphanView,
    updateLayoutForWidth,
    checkOverflow,
  ])

  const badgeCount =
    (logEntries?.errors?.length ?? 0) + (logEntries?.warnings?.length ?? 0)

  // Keep context synchronized before paint so PdfViewerControlsToolbar never
  // lags one frame behind the outer toolbar mode class.
  useLayoutEffect(() => {
    setToolbarMode(toolbarMode)
    setUseSmallControls(useSmallControls)
  }, [setToolbarMode, setUseSmallControls, toolbarMode, useSmallControls])

  useLayoutEffect(() => {
    if (isLayoutSynced) {
      checkOverflow()
    }
  }, [checkOverflow, layoutStep, badgeCount, isLayoutSynced])

  let content = (
    <PdfPreviewHybridToolbarInner
      toolbarMode={toolbarMode}
      showCompileTimer={showCompileTimer}
      onControlsContainerRef={handleControlsContainerRef}
    />
  )
  if (orphanState === 'orphan') {
    content = <PdfPreviewHybridToolbarOrphanRefreshInner />
  } else if (orphanState === 'connecting') {
    content = <PdfPreviewHybridToolbarConnectingInner />
  }

  return (
    <OLButtonToolbar
      ref={setToolbarRef}
      className={classNames(
        'toolbar toolbar-pdf toolbar-pdf-hybrid',
        `pdf-toolbar-mode-${toolbarMode}`
      )}
      aria-label={t('pdf')}
    >
      {content}
    </OLButtonToolbar>
  )
}

function PdfPreviewHybridToolbarInner({
  toolbarMode,
  showCompileTimer,
  onControlsContainerRef,
}: {
  toolbarMode: PdfToolbarMode
  showCompileTimer: boolean
  onControlsContainerRef: (element: HTMLDivElement | null) => void
}) {
  const { focusMode } = useLayoutContext()
  const { showLogs } = useCompileContext()
  const isFull = toolbarMode === 'full'
  const isNarrow = toolbarMode === 'narrow'

  return (
    <>
      <div className="toolbar-pdf-left">
        <PdfCompileButton />
        {!isNarrow && <PdfCompileFileLabel />}
        {(isFull || showLogs) && <PdfHybridLogsButton compact={isNarrow} />}
        {isFull && <PdfHybridDownloadButton />}
        {isFull && showCompileTimer && <PdfCompileTime />}
      </div>
      <div className="toolbar-pdf-right">
        <div
          className="toolbar-pdf-controls"
          id="toolbar-pdf-controls"
          ref={onControlsContainerRef}
        />
        {!isFull && !showLogs && <PdfToolbarOverflowMenu mode={toolbarMode} />}
        {!focusMode && <SwitchToEditorButton />}
        <DetachedSynctexControl />
        {/* TODO: should we have code check? */}
      </div>
    </>
  )
}

export default memo(PdfPreviewHybridToolbar)
