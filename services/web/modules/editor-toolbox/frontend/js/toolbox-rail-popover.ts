import ToolboxPointer from './components/toolbox-pointer'
import { getMemory } from './memory'
import { isToolOn } from './tool-switch'
import { toolboxTabRef } from './toolbox-tab'

const toolboxRailPopover = {
  key: 'toolbox-pointer',
  Component: ToolboxPointer,
  ref: toolboxTabRef,
  // read when the editor starts; the pointer itself knows when to stop
  hide:
    !isToolOn('editor-toolbox') || getMemory().pointed || getMemory().opened,
}

export default toolboxRailPopover
