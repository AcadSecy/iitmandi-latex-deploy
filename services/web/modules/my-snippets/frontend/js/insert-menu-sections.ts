import type { MenuSectionStructure } from '@/features/ide-react/components/toolbar/command-dropdown'

// "My snippets…" in the Insert menu; the command is registered by the
// controller inside the editor
const sections: MenuSectionStructure[] = [
  { id: 'insert-my-snippets-section', children: ['my-snippets'] },
]

export default sections
