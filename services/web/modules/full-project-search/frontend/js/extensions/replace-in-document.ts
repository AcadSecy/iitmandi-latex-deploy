import { ViewPlugin } from '@codemirror/view'
import getMeta from '@/utils/meta'
import { findReplacements, lengthAfter } from '../util/replace'
import {
  REPLACE_IN_DOCUMENT_EVENT,
  ReplaceInDocumentRequest,
} from '../util/replace-all'

/**
 * Makes every replacement in the document shown in the editor, as one
 * change that undo reverts in one step. Replace all in project search asks
 * for this with a window event, so the open document is changed through the
 * editor rather than underneath it.
 */
const replaceInDocument = (docId: string | undefined) =>
  ViewPlugin.define(view => {
    const listener = (event: Event) => {
      const request = (event as CustomEvent<ReplaceInDocumentRequest>).detail
      if (!docId || request.docId !== docId || request.replaced != null) {
        return
      }
      if (view.state.readOnly) {
        return
      }

      const content = view.state.doc.toString()
      const changes = findReplacements(content, request.query, request.replace)
      const maxDocLength = getMeta('ol-maxDocLength')
      if (maxDocLength && lengthAfter(content, changes) > maxDocLength) {
        // leave `replaced` unset: the file is reported as not changed
        return
      }
      if (changes.length > 0) {
        const before = view.state.doc
        view.dispatch({ changes, userEvent: 'input.replace.all' })
        if (view.state.doc === before) {
          // refused, such as with too many tracked changes
          return
        }
      }
      request.replaced = changes.length
    }

    window.addEventListener(REPLACE_IN_DOCUMENT_EVENT, listener)

    return {
      destroy() {
        window.removeEventListener(REPLACE_IN_DOCUMENT_EVENT, listener)
      },
    }
  })

// `currentDoc.currentDoc` is the document this editor state was created for,
// the same one the realtime extension sends changes to
export const extension = (options: Record<string, any>) =>
  replaceInDocument(options.currentDoc?.currentDoc?.doc_id)
