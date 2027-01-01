import getMeta from '@/utils/meta'

/**
 * The tools that a server can switch off one by one. EDITOR_TOOLS_OFF in the
 * environment lists the names to leave out, separated by commas.
 */
export type ToolName =
  | 'editor-toolbox'
  | 'flowchart-maker'
  | 'circuit-maker'
  | 'gantt-chart'
  | 'qr-code'
  | 'matrix-tools'
  | 'revision-cards'
  | 'project-map'
  | 'latex-practice'
  | 'read-aloud'
  | 'figure-grid'
  | 'table-fit'
  | 'my-details'
  | 'line-fit'
  | 'equation-picture'
  | 'pdf-search'
  | 'submit-check'
  | 'section-words'
  | 'writing-hints'
  | 'slides-maker'
  | 'help-search'
  | 'chart-maker'
  | 'force-diagram'
  | 'chemistry-tools'
  | 'units-tools'
  | 'formula-library'
  | 'picture-editor'
  | 'excel-table'
  | 'box-maker'
  | 'hindi-typing'
  | 'text-converter'
  | 'explain-latex'
  | 'reference-check'
  | 'mail-merge'
  | 'slides-handout'

export function isToolOn(name: ToolName) {
  return !getMeta('ol-ExposedSettings')?.editorToolsOff?.includes(name)
}
