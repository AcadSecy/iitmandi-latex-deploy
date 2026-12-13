import type { MenuSectionStructure } from '@/features/ide-react/components/toolbar/command-dropdown'

// "Commutative diagram" in the Insert menu; the command is registered by the
// commutative diagram controller inside the editor
const sections: MenuSectionStructure[] = [
  {
    id: 'insert-commutative-diagram-section',
    children: ['insert-commutative-diagram'],
  },
]

export default sections
