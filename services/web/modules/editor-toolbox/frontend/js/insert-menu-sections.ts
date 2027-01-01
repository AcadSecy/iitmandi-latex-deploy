import i18n from 'i18next'
import type { MenuSectionStructure } from '@/features/ide-react/components/toolbar/command-dropdown'

// The drawing and table tools in the Insert menu; each command is registered
// by its own controller, and one that is switched off does not show. In a menu
// of their own, because the Insert menu has to fit on a laptop's screen.
const sections: MenuSectionStructure[] = [
  {
    id: 'insert-tools-section',
    children: [
      {
        id: 'insert-tools-group',
        // read on each render, after the translations have loaded
        get title() {
          return i18n.t('toolbox_draw_and_calculate')
        },
        children: [
          'insert-flowchart',
          'insert-circuit',
          'insert-gantt-chart',
          'insert-matrix',
          'insert-truth-table',
          'insert-qr-code',
          'insert-figure-grid',
          'insert-line-fit',
          'insert-chart',
          'insert-force-diagram',
          'insert-reaction',
          'insert-quantity',
          'insert-formula',
          'insert-box',
          'insert-excel-table',
        ],
      },
    ],
  },
]

export default sections
