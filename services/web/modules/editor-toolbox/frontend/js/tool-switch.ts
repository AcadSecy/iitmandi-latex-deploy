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

export function isToolOn(name: ToolName) {
  return !getMeta('ol-ExposedSettings')?.editorToolsOff?.includes(name)
}
