import type { MenuSectionStructure } from '@/features/ide-react/components/toolbar/command-dropdown'

// "Tidy indentation" in the Format menu; the command is registered by the
// controller inside the editor
const sections: MenuSectionStructure[] = [
  { id: 'format-tidy-indentation', children: ['tidy-indentation'] },
]

export default sections
