import type { MenuSectionStructure } from '@/features/ide-react/components/toolbar/command-dropdown'

// "Accessible PDF" in the Insert menu; the command is registered by the
// accessible PDF controller inside the editor
const sections: MenuSectionStructure[] = [
  {
    id: 'insert-accessible-pdf-section',
    children: ['insert-accessible-pdf'],
  },
]

export default sections
