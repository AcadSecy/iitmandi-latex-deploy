import {
  ChangeDesc,
  Extension,
  Prec,
  StateEffect,
  StateField,
} from '@codemirror/state'
import { isolateHistory } from '@codemirror/commands'
import { EditorView } from '@codemirror/view'
import { setDocNameEffect } from '@/features/source-editor/extensions/doc-name'
import { sourceOnly } from '@/features/source-editor/extensions/visual/visual'
import { neededPackageChanges } from '@/features/source-editor/utils/needed-packages'
import {
  figureInsertion,
  isTeXFile,
  pastedImageFile,
} from '../utils/pasted-image'

/**
 * Pasting an image into a .tex file in the code editor uploads it to the
 * `figures` folder and inserts a figure that shows it.
 *
 * This extension takes the paste: when the clipboard holds one image and the
 * open file is a .tex file, it asks the editor's paste-image controller
 * (`paste-image-controller.tsx`), with a window event, whether it can upload
 * it. The controller knows the user's permissions and the file tree; it
 * claims the paste by setting `handled`, and the paste goes no further. A
 * paste nobody claims is left to the other paste handlers: the figure modal,
 * or CodeMirror's own text paste.
 *
 * The figure goes where the image was pasted: that range is kept, mapped
 * through edits made while the upload runs, until the figure replaces it.
 */

export const PASTE_IMAGE_EVENT = 'paste-image:paste'

export type PasteImageRequest = {
  view: EditorView
  file: File
  // set by the listener that takes the paste on
  handled: boolean
}

// Not an `input.paste` event: the text inserted is not pasted text, so the
// extensions that follow pastes (paste-table) leave it alone
export const PASTE_IMAGE_USER_EVENT = 'input.paste-image'

type PendingImage = { id: number; from: number; to: number; selected: string }

const addPendingImageEffect = StateEffect.define<PendingImage>()
const removePendingImageEffect = StateEffect.define<number>()

function mapPendingImage(image: PendingImage, changes: ChangeDesc) {
  if (image.from === image.to) {
    // text typed at the paste position goes after the figure
    const pos = changes.mapPos(image.from, -1)
    return { ...image, from: pos, to: pos }
  }
  const from = changes.mapPos(image.from, 1)
  const to = Math.max(from, changes.mapPos(image.to, -1))
  return { ...image, from, to }
}

// Outside `sourceOnly`, so that switching to the visual editor during an
// upload does not lose the position. A different file has a new state, which
// starts with none: the figure is not inserted into the wrong file.
export const pendingImagesField = StateField.define<readonly PendingImage[]>({
  create() {
    return []
  },
  update(images, tr) {
    if (tr.docChanged) {
      images = images.map(image => mapPendingImage(image, tr.changes))
    }
    for (const effect of tr.effects) {
      if (effect.is(addPendingImageEffect)) {
        images = [...images, effect.value]
      } else if (effect.is(removePendingImageEffect)) {
        images = images.filter(image => image.id !== effect.value)
      }
    }
    return images
  },
})

let nextPendingImageId = 1

/** Keeps the main selection, where the figure will go, and returns its id */
export function holdPastePosition(view: EditorView): number {
  const id = nextPendingImageId++
  const { from, to } = view.state.selection.main
  const selected = view.state.sliceDoc(from, to)
  view.dispatch({
    effects: addPendingImageEffect.of({ id, from, to, selected }),
  })
  return id
}

export function releasePastePosition(view: EditorView, id: number) {
  const images = view.state.field(pendingImagesField, false)
  if (images?.some(image => image.id === id)) {
    view.dispatch({ effects: removePendingImageEffect.of(id) })
  }
}

/**
 * Replaces the kept range with a figure showing `figures/<name>`, as one
 * undoable change, with the cursor in `\caption{}`. Returns false if the
 * range is gone (another file is open) or the editor is read-only.
 */
export function insertPastedFigure(
  view: EditorView,
  id: number,
  name: string
): boolean {
  const image = view.state
    .field(pendingImagesField, false)
    ?.find(image => image.id === id)
  if (!image) {
    return false
  }
  if (view.state.readOnly) {
    releasePastePosition(view, id)
    return false
  }
  const { from } = image
  // Keep the selected text if someone edited it while the upload was running.
  const to =
    view.state.sliceDoc(from, image.to) === image.selected ? image.to : from
  const { changes, selection } = figureInsertion(view.state, from, to, name)
  const packages = neededPackageChanges(
    view.state.doc.toString(),
    '\\includegraphics'
  )
  view.dispatch(
    {
      changes,
      selection,
      effects: removePendingImageEffect.of(id),
      userEvent: PASTE_IMAGE_USER_EVENT,
      annotations: isolateHistory.of('full'),
      scrollIntoView: true,
    },
    { changes: packages }
  )
  return true
}

// The open file's name, which changes when the file is renamed
const docNameField = (docName: string) =>
  StateField.define<string>({
    create() {
      return docName
    },
    update(value, tr) {
      for (const effect of tr.effects) {
        if (effect.is(setDocNameEffect)) {
          value = effect.value
        }
      }
      return value
    },
  })

const pasteHandler = (nameField: StateField<string>) =>
  // before the figure modal's paste handler and CodeMirror's own
  Prec.high(
    EditorView.domEventHandlers({
      paste(event, view) {
        if (
          view.state.readOnly ||
          !isTeXFile(view.state.field(nameField, false))
        ) {
          return false
        }
        const file = pastedImageFile(event.clipboardData)
        if (!file) {
          return false
        }
        const request: PasteImageRequest = { view, file, handled: false }
        window.dispatchEvent(
          new CustomEvent(PASTE_IMAGE_EVENT, { detail: request })
        )
        // true: CodeMirror prevents the default and stops other handlers
        return request.handled
      },
    })
  )

export const pasteImage = (docName: string, showVisual: boolean): Extension => {
  const nameField = docNameField(docName)
  return [
    pendingImagesField,
    nameField,
    // the visual editor has its own paste handling
    sourceOnly(showVisual, pasteHandler(nameField)),
  ]
}

export const extension = (options: Record<string, any>): Extension =>
  pasteImage(options.docName ?? '', Boolean(options.showVisual))
