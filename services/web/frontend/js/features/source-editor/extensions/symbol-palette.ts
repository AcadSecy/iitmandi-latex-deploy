import { ViewPlugin } from '@codemirror/view'
import { insertSymbol } from '../utils/insert-symbol'
import { neededPackageChanges } from '../utils/needed-packages'

/**
 * A custom extension that listens for an `editor:insert-symbol` event and inserts the given content into the document.
 */
export const symbolPalette = () => {
  return ViewPlugin.define(view => {
    const listener = (event: Event) => {
      const symbol = (event as CustomEvent<{ command: string }>).detail

      view.focus()

      const spec = view.state.changeByRange(range =>
        insertSymbol(view.state, range, symbol.command)
      )

      view.dispatch(
        spec,
        {
          changes: neededPackageChanges(
            view.state.doc.toString(),
            symbol.command
          ),
        },
        { scrollIntoView: true }
      )
    }

    window.addEventListener('editor:insert-symbol', listener)

    return {
      destroy() {
        window.removeEventListener('editor:insert-symbol', listener)
      },
    }
  })
}
