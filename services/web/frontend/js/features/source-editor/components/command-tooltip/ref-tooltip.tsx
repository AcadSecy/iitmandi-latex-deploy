import { FC, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  useCodeMirrorStateContext,
  useCodeMirrorViewContext,
} from '../codemirror-context'
import { resolveCommandNode } from '../../extensions/command-tooltip'
import {
  LabelArgument,
  RefArgument,
  ShortArg,
  ShortTextArgument,
} from '../../lezer-latex/latex.terms.mjs'
import { SyntaxNode } from '@lezer/common'
import { syntaxTree } from '@codemirror/language'
import {
  EditorSelection,
  EditorState,
  TransactionSpec,
} from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import OLButton from '@/shared/components/ol/ol-button'
import MaterialIcon from '@/shared/components/material-icon'
import { useOpenLabelInProject } from '../../hooks/use-open-label-in-project'

export const RefTooltipContent: FC = () => {
  const { t } = useTranslation()
  const view = useCodeMirrorViewContext()
  const state = useCodeMirrorStateContext()
  const openLabelInProject = useOpenLabelInProject()
  const [searching, setSearching] = useState(false)
  // the label that was last looked for and not found in any file
  const [notFound, setNotFound] = useState<string | null>(null)

  const target = readTarget(state)

  return (
    <div className="ol-cm-command-tooltip-content">
      <OLButton
        variant="link"
        type="button"
        className="ol-cm-command-tooltip-link"
        disabled={searching}
        onClick={async () => {
          if (target) {
            const labelNode = findTargetLabel(state, target)
            if (labelNode) {
              view.dispatch(selectNode(labelNode))
              view.focus()
              return
            }

            // look for the label in the other files of the project
            setSearching(true)
            const found = await openLabelInProject(target)
            setSearching(false)
            setNotFound(found ? null : target)
          }
        }}
      >
        <MaterialIcon type="link" />
        {t('open_target')}
      </OLButton>
      {notFound !== null && notFound === target && (
        <div className="ol-cm-command-tooltip-message" role="status">
          {t('label_not_found_in_any_file')}
        </div>
      )}
    </div>
  )
}

const readTarget = (state: EditorState) => {
  const commandNode = resolveCommandNode(state)
  const argumentNode = commandNode
    ?.getChild(RefArgument)
    ?.getChild(ShortTextArgument)
    ?.getChild(ShortArg)

  if (argumentNode) {
    return state.sliceDoc(argumentNode.from, argumentNode.to)
  }
}

const findTargetLabel = (state: EditorState, target: string) => {
  let labelNode: SyntaxNode | undefined

  syntaxTree(state).iterate({
    enter(nodeRef) {
      if (labelNode) {
        return false
      }

      if (nodeRef.type.is(LabelArgument)) {
        const argumentNode = nodeRef.node
          .getChild('ShortTextArgument')
          ?.getChild('ShortArg')

        if (argumentNode) {
          const label = state.sliceDoc(argumentNode.from, argumentNode.to)
          if (label === target) {
            labelNode = argumentNode
          }
        }
      }
    },
  })

  return labelNode
}

const selectNode = (node: SyntaxNode): TransactionSpec => {
  const selection = EditorSelection.range(node.from, node.to)

  return {
    selection,
    effects: EditorView.scrollIntoView(selection, {
      y: 'center',
    }),
  }
}
