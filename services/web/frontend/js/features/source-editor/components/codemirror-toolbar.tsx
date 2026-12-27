import {
  ElementType,
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from './codemirror-context'
import { useResizeObserver } from '@/shared/hooks/use-resize-observer'
import { ToolbarItems } from './toolbar/toolbar-items'
import { ToolbarOverflow } from './toolbar/overflow'
import useDropdown from '../../../shared/hooks/use-dropdown'
import { getPanel } from '@codemirror/view'
import { createToolbarPanel } from '../extensions/toolbar/toolbar-panel'
import { DetacherSynctexControl } from '../../pdf-preview/components/detach-synctex-control'
import DetachCompileButtonWrapper from '../../pdf-preview/components/detach-compile-button-wrapper'
import { isVisual } from '../extensions/visual/visual'
import { language } from '@codemirror/language'
import { minimumListDepthForSelection } from '../utils/tree-operations/ancestors'
import { debugConsole } from '@/utils/debugging'
import { useTranslation } from 'react-i18next'
import ReviewPanelHeader from '@/features/review-panel/components/review-panel-header'
import useReviewPanelLayout from '@/features/review-panel/hooks/use-review-panel-layout'
import Breadcrumbs from '@/features/source-editor/extensions/breadcrumbs'
import classNames from 'classnames'
import { useUserSettingsContext } from '@/shared/context/user-settings-context'
import importOverleafModules from '../../../../macros/import-overleaf-module.macro'
import { useLayoutContext } from '@/shared/context/layout-context'
import ReviewPanelHeaderBuffer from '@/features/review-panel/components/review-panel-header-buffer'
import { useAreTabsEnabled } from '@/features/ide-react/hooks/use-are-tabs-enabled'
import { ToolbarLayout, UndoRedoButtons } from './toolbar/toolbar-layout'
import { ToggleSearchButton } from './toolbar/toggle-search-button'
import {
  areOverflowSetsEqual,
  computeToolbarOverflow,
} from '../utils/toolbar-overflow'

const sourceEditorToolbarComponents = importOverleafModules(
  'sourceEditorToolbarComponents'
) as { import: { default: ElementType }; path: string }[]

export const CodeMirrorToolbar = () => {
  const view = useCodeMirrorViewContext()
  const panel = getPanel(view, createToolbarPanel)

  if (!panel) {
    return null
  }

  return createPortal(<Toolbar />, panel.dom)
}

const Toolbar = memo(function Toolbar() {
  const { t, i18n } = useTranslation()
  const state = useCodeMirrorStateContext()
  const view = useCodeMirrorViewContext()
  const {
    userSettings: { breadcrumbs },
  } = useUserSettingsContext()
  const { focusMode } = useLayoutContext()

  const [overflowed, setOverflowed] = useState(false)
  const [compact, setCompact] = useState(false)

  const [overflowedItems, setOverflowedItems] = useState<Set<string>>(new Set())

  const languageName = state.facet(language)?.name
  const visual = isVisual(view)

  const listDepth = minimumListDepthForSelection(state)

  const { showHeader: showReviewPanelHeader } = useReviewPanelLayout()

  const {
    open: overflowOpen,
    onToggle: setOverflowOpen,
    ref: overflowRef,
  } = useDropdown()

  const prevWidthRef = useRef<number | null>(null)
  const buildOverflow = useCallback(
    (element: Element) => {
      const width = element.clientWidth
      if (width === 0) {
        return
      }
      debugConsole.log('recalculating toolbar overflow')

      const buttonGroups = [
        ...element.querySelectorAll<HTMLDivElement>('[data-overflow]'),
      ]

      const { overflowedItems: nextOverflowedItems, compact: isCompact } =
        computeToolbarOverflow(
          buttonGroups,
          () => element.scrollWidth > element.clientWidth,
          nextCompact => {
            element.classList.toggle('ol-cm-toolbar-compact', nextCompact)
          }
        )

      const hasOverflow = nextOverflowedItems.size > 0
      const widthChanged =
        prevWidthRef.current !== null && prevWidthRef.current !== width
      prevWidthRef.current = width

      if (!hasOverflow || widthChanged) {
        setOverflowOpen(false)
      }
      setCompact(prev => (prev === isCompact ? prev : isCompact))
      setOverflowed(prev => (prev === hasOverflow ? prev : hasOverflow))
      setOverflowedItems(prev =>
        areOverflowSetsEqual(prev, nextOverflowedItems)
          ? prev
          : nextOverflowedItems
      )
    },
    [setOverflowOpen]
  )

  // calculate overflow when the container resizes
  const { elementRef, resizeRef } = useResizeObserver(buildOverflow)

  // calculate overflow when `languageName`, `listDepth`, `visual`, or UI language change
  useEffect(() => {
    if (resizeRef.current) {
      buildOverflow(resizeRef.current.element)
    }
  }, [buildOverflow, i18n.language, languageName, listDepth, resizeRef, visual])

  // Calculate it again once the button of the overflow menu is there: it takes
  // room too, and without it the last button was cut off on some phones.
  useEffect(() => {
    if (overflowed && resizeRef.current) {
      buildOverflow(resizeRef.current.element)
    }
  }, [buildOverflow, overflowed, resizeRef])

  // calculate overflow when toolbar content changes
  const observerRef = useRef<MutationObserver | null>(null)
  const handleToolbar = useCallback(
    (node: HTMLDivElement) => {
      // register the resize observer on the toolbar node
      elementRef(node)

      if (observerRef.current) {
        observerRef.current.disconnect()
        observerRef.current = null
      }

      if (!('MutationObserver' in window)) {
        return
      }

      if (node) {
        observerRef.current = new MutationObserver(() => {
          if (resizeRef.current) {
            buildOverflow(resizeRef.current.element)
          }
        })

        observerRef.current.observe(node, { childList: true, subtree: true })
      }
    },
    [buildOverflow, elementRef, resizeRef]
  )

  // calculate overflow when active element changes to/from inside a table
  const insideTable = document.activeElement?.closest(
    '.table-generator-help-modal,.table-generator,.table-generator-width-modal'
  )
  useEffect(() => {
    if (resizeRef.current) {
      buildOverflow(resizeRef.current.element)
    }
  }, [buildOverflow, insideTable, resizeRef])

  const showActions = !state.readOnly && !insideTable
  const showOverflowUndoRedo =
    !state.readOnly && overflowedItems.has('group-undo-redo')
  const tabsVisible = useAreTabsEnabled()

  if (focusMode) {
    return null
  }

  return (
    <>
      {showReviewPanelHeader &&
        (tabsVisible ? <ReviewPanelHeaderBuffer /> : <ReviewPanelHeader />)}
      <div
        id="ol-cm-toolbar-wrapper"
        className={classNames('ol-cm-toolbar-wrapper', {
          'ol-cm-toolbar-wrapper-indented': showReviewPanelHeader,
          // The border is only needed when the header is flush with the
          // toolbar, which is the case when tabs are disabled and the review
          // panel is shown
          'ol-cm-toolbar-wrapper-needs-border':
            showReviewPanelHeader && !tabsVisible,
        })}
      >
        <div
          role="toolbar"
          aria-label={t('toolbar_editor')}
          className={classNames('ol-cm-toolbar toolbar-editor', {
            'ol-cm-toolbar-compact': compact,
          })}
          ref={handleToolbar}
        >
          <ToolbarLayout.Left
            canEdit={!state.readOnly}
            showActions={showActions}
          >
            {showActions && (
              <ToolbarItems
                state={state}
                languageName={languageName}
                visual={visual}
                listDepth={listDepth}
              />
            )}
          </ToolbarLayout.Left>
          <div className="ol-cm-toolbar-button-group ol-cm-toolbar-stretch">
            {(showActions ||
              showOverflowUndoRedo ||
              overflowedItems.has('search')) && (
              <ToolbarOverflow
                overflowed={overflowed}
                overflowOpen={overflowOpen}
                setOverflowOpen={setOverflowOpen}
                overflowRef={overflowRef}
              >
                {showOverflowUndoRedo && (
                  <div
                    role="group"
                    className="ol-editor-toolbar-button-group"
                    aria-label={t('toolbar_undo_redo_actions')}
                  >
                    <UndoRedoButtons />
                  </div>
                )}
                {showActions && (
                  <ToolbarItems
                    state={state}
                    overflowed={overflowedItems}
                    languageName={languageName}
                    visual={visual}
                    listDepth={listDepth}
                  />
                )}
                {overflowedItems.has('search') && (
                  <ToggleSearchButton state={state} showLabel />
                )}
              </ToolbarOverflow>
            )}
          </div>
          <ToolbarLayout.Right canSearchInFile={true}>
            <DetacherSynctexControl />
            <DetachCompileButtonWrapper />
          </ToolbarLayout.Right>
        </div>
        {sourceEditorToolbarComponents.map(
          ({ import: { default: Component }, path }) => (
            <Component key={path} />
          )
        )}
        {breadcrumbs && <Breadcrumbs />}
      </div>
    </>
  )
})
