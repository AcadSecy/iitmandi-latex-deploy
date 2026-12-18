import { Completion, CompletionContext } from '@codemirror/autocomplete'
import { EditorView } from '@codemirror/view'
import i18n from 'i18next'
import { ifInType } from '@/features/source-editor/utils/tree-operations/completions'
import {
  SlashAction,
  addSlashActions,
} from '../../../slash-insert/frontend/completions/slash-insert'
import { getSnippets } from './snippet-store'
import { insertUserSnippet, isCommandName } from './snippet-template'

// Set by the controller inside the editor while the user can open the
// "My snippets" dialog from the slash menu
export const manager: { open: (() => void) | null } = { open: null }

const commandSnippets = () =>
  getSnippets().filter(snippet => isCommandName(snippet.name))

// "/" on an empty line: the user's command snippets, and the dialog
addSlashActions(() => {
  const section = i18n.t('my_snippets')
  const actions: SlashAction[] = commandSnippets().map(({ name, body }) => ({
    label: name,
    section,
    command: (view: EditorView) => insertUserSnippet(view, body),
  }))
  const open = manager.open
  if (open) actions.push({ label: i18n.t('my_snippets_menu'), section, open })
  return actions
})

// Typing a command: snippets named \something, ahead of other commands
function mySnippetsCompletionSource(context: CompletionContext) {
  const typed = context.matchBefore(/\\[A-Za-z]*$/)
  if (!typed) return null
  // \\ is a line break, not the start of a command
  if (context.state.sliceDoc(typed.from - 1, typed.from) === '\\') return null
  const snippets = commandSnippets()
  if (snippets.length === 0) return null
  return {
    from: typed.from,
    validFor: /^\\[A-Za-z]*$/,
    options: snippets.map(
      ({ name, body }): Completion => ({
        label: name,
        detail: i18n.t('my_snippet'),
        type: 'snippet',
        boost: 10,
        apply: (view, completion, from, to) =>
          insertUserSnippet(view, body, from, to),
      })
    ),
  }
}

export default ifInType('$CtrlSeq', mySnippetsCompletionSource)
