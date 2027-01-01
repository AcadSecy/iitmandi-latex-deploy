import { useToolboxMemory } from '../memory'
import '../../stylesheets/toolbox.scss'

/** A dot on the rail tab until somebody has opened the toolbox once */
export default function ToolboxDot() {
  const { opened } = useToolboxMemory()
  return opened ? null : <span className="toolbox-dot" aria-hidden="true" />
}
