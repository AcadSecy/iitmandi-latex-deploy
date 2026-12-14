import { Compartment, Extension, TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { visualOnly } from './visual/visual'

const lineWrappingConf = new Compartment()

// The "Wrap long lines" setting turns soft wrapping off in the code editor
// only, so that a wide table row stays on one line and the editor scrolls
// sideways; the visual editor always wraps.
const configureLineWrapping = (enabled: boolean, visual: boolean) =>
  enabled
    ? EditorView.lineWrapping
    : visualOnly(visual, EditorView.lineWrapping)

export const lineWrapping = (enabled: boolean, visual: boolean): Extension =>
  lineWrappingConf.of(configureLineWrapping(enabled, visual))

export const setLineWrapping = (
  enabled: boolean,
  visual: boolean
): TransactionSpec => ({
  effects: lineWrappingConf.reconfigure(configureLineWrapping(enabled, visual)),
})
