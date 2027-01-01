import { useCallback, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { useEditorViewContext } from '@/features/ide-react/context/editor-view-context'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useRailContext } from '@/features/ide-react/context/rail-context'
import { useLayoutContext } from '@/shared/context/layout-context'
import { getTools, Tool, toolState, ToolState } from './tools'
import { markUsed } from './memory'

export type ListedTool = Tool & { state: Exclude<ToolState, 'hidden'> }

/** The tools that this person can see here, and what opens one */
export function useTools() {
  const { t } = useTranslation()
  const { registry } = useCommandRegistry()
  const { trackedWrite } = usePermissionsContext()
  const { view: editor } = useEditorViewContext()
  const { openTab } = useRailContext()
  const {
    view: layoutView,
    mobilePane,
    focusMode,
    setFocusMode,
  } = useLayoutContext()
  const isPhone = mobilePane !== null
  const editorOpen = editor !== null && layoutView === 'editor'

  const all = useMemo(() => getTools(t), [t])
  const tools = useMemo(
    () =>
      all.flatMap((tool): ListedTool[] => {
        const state = toolState(tool, {
          commands: registry,
          isPhone,
          canEdit: trackedWrite,
          editorOpen,
        })
        return state === 'hidden' ? [] : [{ ...tool, state }]
      }),
    [all, registry, isPhone, trackedWrite, editorOpen]
  )

  // the commands of the moment somebody presses, not of the last drawing
  const commands = useRef(registry)
  commands.current = registry

  const run = useCallback(
    (tool: Tool) => {
      markUsed(tool.id)
      if (tool.tab) {
        if (focusMode) setFocusMode(false)
        openTab(tool.tab)
      } else {
        const command = commands.current.get(tool.command!)
        if (!command?.disabled) command?.handler?.({ location: 'toolbox' })
      }
    },
    [focusMode, openTab, setFocusMode]
  )

  return { tools, run }
}
