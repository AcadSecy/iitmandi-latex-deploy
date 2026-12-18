import {
  closeCompletion,
  Completion,
  CompletionContext,
  CompletionResult,
  completionStatus,
  currentCompletions,
} from '@codemirror/autocomplete'
import { syntaxTreeAvailable } from '@codemirror/language'
import { StateEffect } from '@codemirror/state'
import { EditorView, ViewPlugin } from '@codemirror/view'
import i18n from 'i18next'
import { FigureModalSource } from '@/features/source-editor/components/figure-modal/figure-modal-context'
import {
  insertCite,
  insertTable,
  wrapInDisplayMath,
} from '@/features/source-editor/extensions/toolbar/commands'
import { isVisual } from '@/features/source-editor/extensions/visual/visual'
import { ancestorNodeOfType } from '@/features/source-editor/utils/tree-operations/ancestors'
import {
  blockTemplates,
  insertFootnote,
  insertSnippet,
  insertText,
} from './blocks'
import {
  eqrefAvailable,
  labelKind,
  labelSections,
  projectLabels,
  ReferenceCommand,
} from './references'
import { modalInsertion, replaceQuery } from './transactions'

const excludedNodeTypes = [
  '$MathContainer',
  'EquationEnvironment',
  'EquationArrayEnvironment',
  'VerbatimEnvironment',
  'VerbContent',
  'LstInlineContent',
  'Comment',
  '$Argument',
]

const slashOptions = new WeakSet<Completion>()
const blocked = (view: EditorView) =>
  view.state.readOnly ||
  isVisual(view) ||
  view.composing ||
  view.compositionStarted
const hasSlashPopup = (view: EditorView) =>
  currentCompletions(view.state).some(option => slashOptions.has(option))

// The equation editor module (modules/equation-editor) cancels this event
// when it is installed and can insert in this file; only then is its entry
// offered, so that it never removes the query and opens nothing.
const equationEditorAvailable = () =>
  !window.dispatchEvent(
    new CustomEvent('equation-editor:available', { cancelable: true })
  )

// The completion-source hook supplies no permanent view extension. Install the
// small lifecycle guard once, when this view first offers slash completions.
const popupGuard = ViewPlugin.define(
  view => {
    let alive = true
    return {
      update() {
        if (blocked(view) && hasSlashPopup(view)) {
          // View updates cannot dispatch recursively.
          queueMicrotask(() => {
            if (alive && blocked(view) && hasSlashPopup(view)) {
              closeCompletion(view)
            }
          })
        }
      },
      destroy() {
        alive = false
      },
    }
  },
  {
    eventHandlers: {
      compositionstart(_event, view) {
        if (hasSlashPopup(view)) closeCompletion(view)
        return false
      },
    },
  }
)

// Entries that other modules add to the menu, such as the user's own
// snippets (modules/my-snippets). `open` runs once the query is removed.
export type SlashAction = {
  label: string
  detail?: string
  section?: string
  command?: (view: EditorView) => unknown
  open?: () => void
}
const moduleActions: (() => SlashAction[])[] = []
export function addSlashActions(provider: () => SlashAction[]) {
  moduleActions.push(provider)
}

type Placement = {
  context: CompletionContext
  slash: number
  from: number
  to: number
}

// Every option revalidates before it edits, so a retained result cannot
// apply after permissions, mode, syntax or the query itself have changed.
function slashOption(
  completion: Omit<Completion, 'apply'>,
  fromPopup: boolean,
  run: (view: EditorView, completion: Completion, at: Placement) => void
) {
  const option: Completion = {
    ...completion,
    apply(view, completion, from, to) {
      // Recheck a retained result against current permissions, mode, syntax
      // and selection, including results invalidated by settings changes.
      const context = new CompletionContext(
        view.state,
        view.state.selection.main.head,
        false,
        view
      )
      const current = slashInsert(context)
      if (
        !current ||
        current.from !== from ||
        view.state.selection.main.head !== to ||
        (fromPopup && !currentCompletions(view.state).includes(completion))
      ) {
        closeCompletion(view)
        return
      }
      const slash = view.state.doc.lineAt(to).from
      run(view, completion, { context, slash, from, to })
    },
  }
  slashOptions.add(option)
  return option
}

// "/ref" (or "/eqref") followed by letters that filter the labels. While the
// letters still spell "reference" they are not used as a filter, and after
// the whole word only the letters past it are.
function referenceQuery(query: string, eqref: boolean) {
  const match = /^(eq)?ref(\p{L}*)$/iu.exec(query)
  if (!match || (match[1] && !eqref)) return null
  const command: ReferenceCommand = match[1] ? 'eqref' : 'ref'
  const letters = match[2].toLowerCase()
  const spelled = letters.startsWith('erence')
    ? 'erence'.length
    : 'erence'.startsWith(letters)
      ? letters.length
      : 0
  return {
    command,
    filterFrom: query.length - match[2].length + spelled,
  }
}

export default function slashInsert(
  context: CompletionContext
): CompletionResult | null {
  const { state, pos, view } = context
  if (
    state.readOnly ||
    state.selection.ranges.length > 1 ||
    !state.selection.main.empty ||
    !syntaxTreeAvailable(state, pos) ||
    (view && blocked(view))
  ) {
    return null
  }

  const line = state.doc.lineAt(pos)
  if (pos !== line.to || !/^\/\p{L}*$/u.test(line.text)) return null
  if (
    excludedNodeTypes.some(type => ancestorNodeOfType(state, pos, type, -1))
  ) {
    return null
  }
  if (view && !view.plugin(popupGuard)) {
    view.dispatch({ effects: StateEffect.appendConfig.of(popupGuard) })
  }
  const fromPopup = completionStatus(state) !== null
  const labels = projectLabels(context)
  const eqref = eqrefAvailable(state)

  const labelQuery = labels.length
    ? referenceQuery(line.text.slice(1), eqref)
    : null
  if (labelQuery) {
    const { command, filterFrom } = labelQuery
    const sections = labelSections(command)
    return {
      from: line.from + 1 + filterFrom,
      options: labels.map(label =>
        slashOption(
          { label, type: 'label', section: sections[labelKind(label)] },
          fromPopup,
          (view, completion, { slash, to }) =>
            replaceQuery(
              view,
              completion,
              slash,
              to,
              insertText(`\\${command}{${label}}`)
            )
        )
      ),
    }
  }

  const actions: (SlashAction & {
    modal?: 'figure' | 'citation' | 'equation'
    reference?: ReferenceCommand
  })[] = [
    { label: i18n.t('display_math'), command: wrapInDisplayMath },
    {
      label: i18n.t('table'),
      command: (view: EditorView) => insertTable(view, 3, 3),
    },
    { label: i18n.t('figure'), modal: 'figure' },
    { label: i18n.t('citation'), command: insertCite, modal: 'citation' },
    {
      label: i18n.t('section'),
      command: insertSnippet(blockTemplates.section),
    },
    {
      label: i18n.t('subsection'),
      command: insertSnippet(blockTemplates.subsection),
    },
    {
      label: i18n.t('bullet_list'),
      command: insertSnippet(blockTemplates.itemize),
    },
    {
      label: i18n.t('numbered_list'),
      command: insertSnippet(blockTemplates.enumerate),
    },
    {
      label: i18n.t('numbered_equation'),
      command: insertSnippet(blockTemplates.equation),
    },
    { label: i18n.t('footnote'), command: insertFootnote },
    {
      label: i18n.t('code_listing'),
      command: insertSnippet(blockTemplates.verbatim),
    },
    { label: i18n.t('reference'), reference: 'ref' },
  ]
  if (eqref) {
    actions.push({ label: i18n.t('equation_reference'), reference: 'eqref' })
  }
  if (equationEditorAvailable()) {
    // next to Display math
    actions.splice(1, 0, {
      label: i18n.t('equation_editor'),
      modal: 'equation',
    })
  }
  actions.push(...moduleActions.flatMap(provider => provider()))

  return {
    from: line.from + 1,
    options: actions.map(({ label, command, modal, reference, ...extra }) =>
      slashOption(
        { label, detail: extra.detail, section: extra.section },
        fromPopup,
        (view, completion, { context, slash, from, to }) => {
          if (reference && projectLabels(context).length) {
            // Complete the query to "/ref" as if typed, which reopens the
            // popup on the project's labels.
            view.dispatch({
              changes: { from, to, insert: reference },
              selection: { anchor: from + reference.length },
              userEvent: 'input.type',
            })
            return
          }
          const opening = replaceQuery(
            view,
            completion,
            slash,
            to,
            reference ? insertSnippet(`\\${reference}{\${}}\${}`) : command,
            Boolean(modal)
          )
          if (modal === 'figure') {
            window.dispatchEvent(
              new CustomEvent('figure-modal:open', {
                detail: {
                  source: FigureModalSource.FILE_TREE,
                  insert: modalInsertion(view, opening),
                },
              })
            )
          } else if (modal === 'equation') {
            window.dispatchEvent(
              new CustomEvent('equation-editor:open', {
                detail: { insert: modalInsertion(view, opening) },
              })
            )
          } else if (modal === 'citation') {
            const { from, to } = view.state.selection.main
            window.dispatchEvent(
              new CustomEvent('reference:openPicker', {
                detail: {
                  insertFrom: from,
                  insertTo: to,
                  braceFrom: from,
                  braceTo: to,
                  selectedTokens: [],
                  insert: modalInsertion(view, opening),
                },
              })
            )
          }
          extra.open?.()
        }
      )
    ),
  }
}
