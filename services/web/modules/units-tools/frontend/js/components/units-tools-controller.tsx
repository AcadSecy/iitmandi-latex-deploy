import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { retryImport } from '@/utils/retry-import'
import DialogGuard from '../../../../editor-toolbox/frontend/js/components/dialog-guard'
import type { Commands } from '../quantity'
import { commandsFor } from '../siunitx-style'
import { PlaceStart, usePlaceTool } from '../use-place-tool'

const QuantityDialog = lazy(() =>
  retryImport(() => import('./quantity-dialog'))
)
const UncertaintyDialog = lazy(() =>
  retryImport(() => import('./uncertainty-dialog'))
)

/** \qty or \SI, whichever the texts of the project use */
function useCommands(start: PlaceStart | null) {
  const { projectSnapshot } = useProjectContext()
  const [commands, setCommands] = useState<Commands>('qty')
  useEffect(() => {
    if (!start) return
    let cancelled = false
    setCommands(commandsFor([start.text]))
    const look = async () => {
      await projectSnapshot.refresh()
      const texts = [start.text]
      for (const path of projectSnapshot.getDocPaths()) {
        if (/\.(?:tex|sty|cls)$/i.test(path)) {
          texts.push(projectSnapshot.getDocContents(path) ?? '')
        }
      }
      if (!cancelled) setCommands(commandsFor(texts))
    }
    // without the other files the open one has to do
    look().catch(debugConsole.error)
    return () => {
      cancelled = true
    }
  }, [projectSnapshot, start])
  return commands
}

// Rendered inside the editor: "Insert > Number with unit" and "Uncertainty"
export default function UnitsToolsController() {
  const { t } = useTranslation()
  const quantity = usePlaceTool({
    tool: 'units-tools',
    command: 'insert-quantity',
    label: 'units_insert_quantity',
    menuLabel: 'toolbox_quantity',
  })
  const uncertainty = usePlaceTool({
    tool: 'units-tools',
    command: 'insert-uncertainty',
    label: 'units_insert_uncertainty',
    menuLabel: 'toolbox_uncertainty',
  })
  const commands = useCommands(quantity.start ?? uncertainty.start)

  if (quantity.start) {
    return (
      <DialogGuard
        tool="units-tools"
        title={t('toolbox_quantity')}
        onClose={quantity.close}
      >
        <Suspense fallback={null}>
          <QuantityDialog
            start={quantity.start}
            commands={commands}
            onInsert={quantity.insert}
            onCancel={quantity.close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  if (uncertainty.start) {
    return (
      <DialogGuard
        tool="units-tools"
        title={t('toolbox_uncertainty')}
        onClose={uncertainty.close}
      >
        <Suspense fallback={null}>
          <UncertaintyDialog
            start={uncertainty.start}
            commands={commands}
            onInsert={uncertainty.insert}
            onCancel={uncertainty.close}
          />
        </Suspense>
      </DialogGuard>
    )
  }
  return null
}
