import { useEditorContext } from '@/shared/context/editor-context'
import getMeta from '@/utils/meta'

export function useChatAvailable(): boolean {
  const { isRestrictedTokenMember } = useEditorContext()
  return (
    Boolean(getMeta('ol-capabilities')?.includes('chat')) &&
    !isRestrictedTokenMember &&
    !getMeta('ol-anonymous')
  )
}
