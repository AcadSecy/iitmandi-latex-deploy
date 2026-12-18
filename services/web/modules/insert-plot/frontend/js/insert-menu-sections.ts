import type { MenuSectionStructure } from '@/features/ide-react/components/toolbar/command-dropdown'

// "Plot" in the Insert menu; the command is registered by the plot
// controller inside the editor
const sections: MenuSectionStructure[] = [
  { id: 'insert-plot-section', children: ['insert-plot'] },
]

export default sections
