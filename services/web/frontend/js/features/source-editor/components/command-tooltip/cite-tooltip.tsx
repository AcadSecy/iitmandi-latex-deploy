import { FC } from 'react'
import { useTranslation } from 'react-i18next'
import { EditorState } from '@codemirror/state'
import { useCodeMirrorStateContext } from '../codemirror-context'
import { resolveCommandNode } from '../../extensions/command-tooltip'
import {
  BibKeyArgument,
  ShortArg,
  ShortTextArgument,
} from '../../lezer-latex/latex.terms.mjs'
import { citeKeyAtOffset } from '../../utils/find-bib-entry'
import { useBibEntry } from '../../hooks/use-bib-entry'
import OLButton from '@/shared/components/ol/ol-button'
import MaterialIcon from '@/shared/components/material-icon'

export const CiteTooltipContent: FC = () => {
  const { t } = useTranslation()
  const state = useCodeMirrorStateContext()
  const key = readCiteKey(state)
  const { lookup, openBibEntry } = useBibEntry(key)

  if (!key || !lookup) {
    return null
  }

  if (lookup.status === 'loading') {
    return (
      <div className="ol-cm-command-tooltip-content">
        <div className="ol-cm-command-tooltip-message">{t('loading')}…</div>
      </div>
    )
  }

  if (lookup.status === 'not-found') {
    return (
      <div className="ol-cm-command-tooltip-content">
        <div className="ol-cm-command-tooltip-message" role="status">
          {t('citation_not_found_in_any_bib_file', { key })}
        </div>
      </div>
    )
  }

  const { details, location } = lookup

  return (
    <div className="ol-cm-command-tooltip-content">
      {details && (
        <div
          className="ol-cm-command-tooltip-message ol-cm-citation-details"
          translate="no"
        >
          {details.title && (
            <div className="ol-cm-citation-title" dir="auto">
              {details.title}
            </div>
          )}
          {details.authors && <div dir="auto">{details.authors}</div>}
          {details.year && <div>{details.year}</div>}
        </div>
      )}
      {location && (
        <OLButton
          variant="link"
          type="button"
          className="ol-cm-command-tooltip-link"
          onClick={() => openBibEntry(location, key)}
        >
          <MaterialIcon type="menu_book" />
          {t('open_entry_in_file', { file: location.path })}
        </OLButton>
      )}
    </div>
  )
}

const readCiteKey = (state: EditorState) => {
  const commandNode = resolveCommandNode(state)
  const argumentNode = commandNode
    ?.getChild(BibKeyArgument)
    ?.getChild(ShortTextArgument)
    ?.getChild(ShortArg)

  if (argumentNode) {
    const text = state.sliceDoc(argumentNode.from, argumentNode.to)
    return citeKeyAtOffset(text, state.selection.main.head - argumentNode.from)
  }

  return null
}
