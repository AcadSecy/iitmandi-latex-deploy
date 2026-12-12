import { CompletionContext, CompletionSection } from '@codemirror/autocomplete'
import { EditorState } from '@codemirror/state'
import i18n from 'i18next'
import { metadataState } from '@/features/source-editor/extensions/language'
import { buildLabelCompletions } from '@/features/source-editor/languages/latex/completions/labels'
import { Completions } from '@/features/source-editor/languages/latex/completions/types'

export type ReferenceCommand = 'ref' | 'eqref'

// Label kinds in list order, recognised from the conventional label prefix.
const kinds = [
  { prefixes: ['fig'], name: () => i18n.t('figure') },
  { prefixes: ['tab'], name: () => i18n.t('table') },
  { prefixes: ['eq'], name: () => i18n.t('equation') },
  { prefixes: ['sec', 'subsec'], name: () => i18n.t('section') },
  { prefixes: ['chap', 'ch'], name: () => i18n.t('chapter') },
]

export function labelKind(label: string) {
  const prefix = /^([a-z]+):/i.exec(label)?.[1].toLowerCase()
  const index = kinds.findIndex(
    kind => prefix !== undefined && kind.prefixes.includes(prefix)
  )
  return index < 0 ? kinds.length : index
}

// One section per kind; \eqref lists equations first.
export function labelSections(command: ReferenceCommand): CompletionSection[] {
  const equations = 2
  return [...kinds.map(kind => kind.name()), i18n.t('other')].map(
    (name, index) => ({
      name,
      rank: command === 'eqref' && index === equations ? -1 : index,
    })
  )
}

// The project's labels, as listed for \ref{} arguments by the LaTeX language.
export function projectLabels(context: CompletionContext) {
  const completions: Completions = { labels: [] }
  buildLabelCompletions(completions, context)
  return [...new Set(completions.labels.map(option => option.label))]
}

// \eqref is defined by amsmath (also loaded by mathtools).
export function eqrefAvailable(state: EditorState) {
  const packages = state.field(metadataState, false)?.packageNames
  return Boolean(packages?.has('amsmath') || packages?.has('mathtools'))
}
