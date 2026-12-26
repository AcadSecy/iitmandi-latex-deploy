import { useEditorPropertiesContext } from '@/features/ide-react/context/editor-properties-context'
import { useIdeReactContext } from '@/features/ide-react/context/ide-react-context'

type Mode = 'view' | 'review' | 'edit'

export const useTrackingChangesMode = (): Mode => {
  const { trackChanges } = useEditorPropertiesContext()
  const { permissionsLevel } = useIdeReactContext()

  if (permissionsLevel === 'readOnly') {
    return 'view'
  } else if (permissionsLevel === 'review') {
    return 'review'
  }

  return trackChanges ? 'review' : 'edit'
}
