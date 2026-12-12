import type { MenuSectionStructure } from '@/features/ide-react/components/toolbar/command-dropdown'

// "Equation editor" in the Insert menu; the command is registered by the
// equation editor controller inside the editor
const sections: MenuSectionStructure[] = [
  {
    id: 'insert-equation-editor-section',
    children: ['insert-equation-editor'],
  },
]

export default sections
