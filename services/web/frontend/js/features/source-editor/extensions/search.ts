import {
  search as _search,
  setSearchQuery,
  getSearchQuery,
  openSearchPanel,
  SearchQuery,
  searchPanelOpen,
  searchKeymap,
  highlightSelectionMatches,
  togglePanel,
} from '@codemirror/search'
import {
  Decoration,
  EditorView,
  KeyBinding,
  keymap,
  ViewPlugin,
  ViewUpdate,
} from '@codemirror/view'
import {
  Annotation,
  ChangeDesc,
  Compartment,
  EditorSelection,
  EditorState,
  Prec,
  SelectionRange,
  StateEffect,
  StateField,
  Transaction,
  TransactionSpec,
} from '@codemirror/state'
import { sendSearchEvent } from '@/features/event-tracking/search-events'
import { isVisual } from '@/features/source-editor/extensions/visual/visual'
import { beforeChangeDocEffect } from '@/features/source-editor/extensions/before-change-doc'

// Marks that belong to the letter before them but are not letters themselves:
// the virama of Indian scripts, and accents written as a character of their
// own. Without them "Whole word" finds a word inside a longer one.
const createMarks = () => {
  let marks = '\u200c\u200d' // the joiners of Indian and Persian scripts
  for (let code = 0x0300; code < 0x10000; code++) {
    const char = String.fromCharCode(code)
    if (/\p{M}/u.test(char) && !/\p{Alphabetic}/u.test(char)) {
      marks += char
    }
  }
  return marks
}
const wordCharacters = [{ wordChars: createMarks() }]

const restoreSearchQueryAnnotation = Annotation.define<boolean>()

const selectNextMatch = (query: SearchQuery, state: EditorState) => {
  if (!query.valid) {
    return false
  }

  let cursor = query.getCursor(state, state.selection.main.from)

  let result = cursor.next()

  if (result.done) {
    cursor = query.getCursor(state)
    result = cursor.next()
  }

  return result.done ? null : result.value
}

const storedSelectionEffect = StateEffect.define<EditorSelection | null>()

// Follow the text of the stored selection. A match that is replaced at its start
// or end stays part of it, while text inserted right at either edge stays
// outside; it is gone once none of its text is left.
const mapStoredSelection = (
  selection: EditorSelection,
  changes: ChangeDesc
): EditorSelection | null => {
  const ranges = selection.ranges
    .map(({ from, to }) => ({
      from: changes.mapPos(from, 1),
      to: changes.mapPos(to, -1),
      deleted: changes.touchesRange(from, to) === 'cover',
    }))
    .filter(({ from, to, deleted }) => from < to && !deleted)
    .map(({ from, to }) => EditorSelection.range(from, to))

  return ranges.length > 0 ? EditorSelection.create(ranges) : null
}

const updateStoredSelection = (
  value: EditorSelection | null,
  tr: Pick<Transaction, 'changes' | 'docChanged' | 'effects'>
) => {
  if (value && tr.docChanged) {
    value = mapStoredSelection(value, tr.changes)
  }

  for (const effect of tr.effects) {
    if (effect.is(storedSelectionEffect)) {
      value = effect.value
    } else if (effect.is(togglePanel) && effect.value === false) {
      value = null // clear the stored selection when closing the search panel
    }
  }

  return value
}

const storedSelectionState = StateField.define<EditorSelection | null>({
  create() {
    return null
  },
  update: updateStoredSelection,
  provide(f) {
    return [
      EditorView.decorations.from(f, selection => {
        if (!selection) {
          return Decoration.none
        }
        const decorations = selection.ranges
          .filter(range => !range.empty)
          .map(range =>
            Decoration.mark({
              class: 'ol-cm-stored-selection',
            }).range(range.from, range.to)
          )
        return Decoration.set(decorations)
      }),
    ]
  },
})

export const getStoredSelection = (state: EditorState) =>
  state.field(storedSelectionState)

export const setStoredSelection = (selection: EditorSelection | null) => {
  return {
    effects: [
      storedSelectionEffect.of(selection),
      // TODO: only disable selection highlighting if the current selection is a search match
      highlightSelectionMatchesConf.reconfigure(
        selection ? [] : highlightSelectionMatchesExtension
      ),
    ],
  }
}

const withScope = (query: SearchQuery, scope: SearchQuery['scope']) =>
  new SearchQuery({
    search: query.search,
    replace: query.replace,
    caseSensitive: query.caseSensitive,
    regexp: query.regexp,
    literal: query.literal,
    wholeWord: query.wholeWord,
    scope,
  })

// The search query holds the stored selection as positions. Move them with the
// text, or a match outside the selection would be found and replaced once the
// text before it has changed; and drop them when the search panel is closed.
const keepSearchWithinStoredSelection = EditorState.transactionExtender.of(
  tr => {
    const { startState } = tr
    const selection = startState.field(storedSelectionState, false)
    if (!selection || tr.effects.some(effect => effect.is(setSearchQuery))) {
      return null
    }
    const updated = updateStoredSelection(selection, tr)
    if (
      updated === selection ||
      tr.effects.some(effect => effect.is(storedSelectionEffect))
    ) {
      return null
    }
    const effects: StateEffect<unknown>[] = []
    const query = getSearchQuery(startState)
    if (query.scope) {
      effects.push(setSearchQuery.of(withScope(query, updated?.ranges)))
    }
    if (!updated) {
      effects.push(
        highlightSelectionMatchesConf.reconfigure(
          highlightSelectionMatchesExtension
        )
      )
    }
    return {
      effects,
      annotations: restoreSearchQueryAnnotation.of(true),
    }
  }
)

const highlightSelectionMatchesConf = new Compartment()

const highlightSelectionMatchesExtension = highlightSelectionMatches({
  wholeWords: true,
})

const scrollToMatch = (range: SelectionRange, view: EditorView) => {
  const coords = {
    from: view.coordsAtPos(range.from),
    to: view.coordsAtPos(range.to),
  }
  const scrollRect = view.scrollDOM.getBoundingClientRect()
  const strategy =
    (coords.from && coords.from.top < scrollRect.top) ||
    (coords.to && coords.to.bottom > scrollRect.bottom)
      ? 'center'
      : 'nearest'

  return EditorView.scrollIntoView(range, {
    y: strategy,
  })
}

const searchEventKeymap: KeyBinding[] = [
  // record an event when the search panel is opened using the keyboard shortcut
  {
    key: 'Mod-f',
    preventDefault: true,
    scope: 'editor search-panel',
    run(view) {
      if (!searchPanelOpen(view.state)) {
        sendSearchEvent('search-open', {
          searchType: 'document',
          method: 'keyboard',
          mode: isVisual(view) ? 'visual' : 'source',
        })
      }
      return false // continue with the regular search shortcut
    },
  },
]

/**
 * A collection of extensions related to the search feature.
 */
export const search = (initialSearchQuery: SearchQuery | null) => {
  let open = false

  return [
    EditorState.languageData.of(() => wordCharacters),

    // keymap for search events
    Prec.high(keymap.of(searchEventKeymap)),

    // keymap for search
    keymap.of(searchKeymap),

    // highlight text which matches the current selection
    highlightSelectionMatchesConf.of(highlightSelectionMatchesExtension),

    // a stored selection for use in "within selection" searches
    storedSelectionState,
    keepSearchWithinStoredSelection,

    /**
     * The CodeMirror `search` extension, configured to create a custom panel element
     * and to scroll the search match into the centre of the viewport when needed.
     */
    _search({
      literal: true,
      // centre the search match if it was outside the visible area
      scrollToMatch,
      createPanel: () => {
        const dom = document.createElement('div')
        dom.className = 'ol-cm-search'

        return {
          dom,
          mount() {
            open = true

            // focus the search input when the panel is already open
            const searchInput =
              dom.querySelector<HTMLInputElement>('[main-field]')
            if (searchInput) {
              searchInput.focus()
              searchInput.select()
            }
          },
          destroy() {
            open = false
          },
        }
      },
    }),

    // restore a stored search and re-open the search panel
    ViewPlugin.define(view => {
      if (initialSearchQuery) {
        const _searchQuery = initialSearchQuery
        window.setTimeout(() => {
          openSearchPanel(view)
          view.dispatch({
            effects: setSearchQuery.of(_searchQuery),
            annotations: restoreSearchQueryAnnotation.of(true),
          })
        }, 0)
      }

      return {
        // Fire an event containing the search query before a document change
        // so that it can be persisted for the next document
        update(update: ViewUpdate) {
          for (const tr of update.transactions) {
            for (const effect of tr.effects) {
              if (effect.is(beforeChangeDocEffect)) {
                // without the selection, which belongs to this document
                const searchQuery = open
                  ? withScope(getSearchQuery(view.state), undefined)
                  : null
                window.dispatchEvent(
                  new CustomEvent('search-panel-before-doc-change', {
                    detail: searchQuery,
                  })
                )
              }
            }
          }
        },
      }
    }),

    // select a match while searching
    EditorView.updateListener.of(update => {
      // if the search panel wasn't open, don't select a match
      if (!searchPanelOpen(update.startState)) {
        return
      }

      for (const tr of update.transactions) {
        // avoid changing the selection and viewport when switching between files
        if (tr.annotation(restoreSearchQueryAnnotation)) {
          continue
        }

        for (const effect of tr.effects) {
          if (effect.is(setSearchQuery)) {
            const query = effect.value
            if (!query) return

            const currentQuery = getSearchQuery(tr.startState)
            if (currentQuery === query) {
              return // avoiding selecting the next match when opening the search form with no selected text
            }

            // The rest of this messes up searching in Vim, which is handled by
            // the Vim extension, so bail out here in Vim mode. Happily, the
            // Vim extension sticks an extra property on the query value that
            // can be checked
            if ('forVim' in query) return

            const next = selectNextMatch(query, tr.state)

            if (next) {
              // select a match if possible
              const spec: TransactionSpec = {
                selection: { anchor: next.from, head: next.to },
                userEvent: 'select.search',
              }

              // scroll into view if not opening the panel
              if (searchPanelOpen(tr.startState)) {
                spec.effects = scrollToMatch(
                  EditorSelection.range(next.from, next.to),
                  update.view
                )
              }

              update.view.dispatch(spec)
            } else {
              // clear the selection if the query became invalid
              const prevQuery = getSearchQuery(tr.startState)

              if (prevQuery.valid) {
                const { from } = tr.startState.selection.main

                update.view.dispatch({
                  selection: { anchor: from },
                })
              }
            }
          }
        }
      }
    }),
    searchFormTheme,
  ]
}

const searchFormTheme = EditorView.theme({
  '.ol-cm-search-form': {
    '--ol-cm-search-form-gap': 'var(--spacing-05)',
    '--ol-cm-search-form-button-margin': 'var(--spacing-02)',
    '--input-border': 'var(--border-primary)',
    '--input-border-focus': 'var(--border-active)',
    padding: 'var(--ol-cm-search-form-gap)',
    display: 'flex',
    gap: 'var(--ol-cm-search-form-gap)',
    '--ol-cm-search-form-focus-shadow':
      'inset 0 1px 1px rgb(0 0 0 / 8%), 0 0 8px rgb(102 175 233 / 60%)',
    '--ol-cm-search-form-error-shadow':
      'inset 0 1px 1px rgb(0 0 0 / 8%), 0 0 8px var(--red-50)',
    containerType: 'inline-size',
    '& .form-control-sm, & .btn-sm': {
      padding: 'var(--spacing-03) var(--spacing-05)',
    },
  },
  '.ol-cm-search-controls': {
    display: 'grid',
    gridTemplateColumns: 'auto auto',
    gridTemplateRows: 'auto auto',
    gap: 'var(--ol-cm-search-form-gap)',
    flex: 1,
  },
  '@container (max-width: 450px)': {
    '.ol-cm-search-controls': {
      gridTemplateColumns: 'auto',
    },
  },
  '.ol-cm-search-form-row': {
    display: 'flex',
    gap: 'var(--ol-cm-search-form-gap)',
    justifyContent: 'space-between',
  },
  '.ol-cm-search-form-group': {
    display: 'flex',
    gap: 'var(--ol-cm-search-form-gap)',
    alignItems: 'center',
  },
  '.ol-cm-search-input-group': {
    backgroundColor: 'var(--bg-primary-themed)',
    border: '1px solid var(--border-primary-themed)',
    borderRadius: 'var(--border-radius-base)',
    width: '100%',
    maxWidth: '50em',
    display: 'inline-flex',
    alignItems: 'center',
    '--input-field-color': 'var(--content-primary-themed)',
    '--input-field-bg': 'var(--bg-primary-themed)',
    '--input-placeholder-content': 'var(--content-placeholder-themed)',
    '--input-field-content-disabled': 'var(--content-disabled-themed)',
    '& input[type="text"]': {
      background: 'none',
      boxShadow: 'none',
      borderRadius: 'var(--border-radius-base)',
    },
    '& input[type="text"]:focus': {
      outline: 'none',
      background: 'none',
      boxShadow: 'none',
    },
    '& .btn.btn': {
      background: 'var(--bg-secondary-themed)',
      color: 'var(--content-secondary-themed)',
      borderRadius: '50%',
      height: '2em',
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      width: '2em',
      marginRight: 'var(--ol-cm-search-form-button-margin)',
      '&.checked': {
        color: 'var(--white)',
        backgroundColor: 'var(--blue-50)',
      },
      '&:active': {
        boxShadow: 'none',
      },
    },
    '&:focus-within': {
      boxShadow: 'var(--ol-cm-search-form-focus-shadow)',
    },
    '& .form-control': {
      color: 'var(--content-primary-themed)',
    },
  },
  '.ol-cm-search-input-group.ol-cm-search-input-error': {
    '&:focus-within': {
      borderColor: 'var(--input-border-danger)',
      boxShadow: 'var(--ol-cm-search-form-error-shadow)',
    },
  },
  '.ol-cm-search-form-input': {
    border: 'none',
  },
  '.ol-cm-search-input-button': {
    background: '#fff',
    color: 'inherit',
    border: 'none',
  },
  '.ol-cm-search-input-button.focused': {
    borderColor: 'var(--input-border-focus)',
    boxShadow: 'var(--ol-cm-search-form-focus-shadow)',
  },
  '.ol-cm-search-form-button-group': {
    flexShrink: 0,
  },
  '.ol-cm-search-form-position': {
    flexShrink: 0,
    color: 'var(--content-secondary-themed)',
    minWidth: '5em',
  },
  '.ol-cm-search-hidden-inputs': {
    position: 'absolute',
    left: '-10000px',
  },
  '.ol-cm-search-form-close': {
    marginLeft: 'auto',
    display: 'flex',
    alignItems: 'start',
  },
  '.ol-cm-search-replace-input': {
    order: 3,
  },
  '.ol-cm-search-replace-buttons': {
    order: 4,
  },
  '.ol-cm-stored-selection': {
    background: 'rgba(125, 125, 125, 0.1)',
    paddingTop: 'var(--half-leading)',
    paddingBottom: 'var(--half-leading)',
  },
  // set the default "match" style
  '.cm-selectionMatch, .cm-searchMatch': {
    backgroundColor: 'transparent',
    outlineOffset: '-1px',
    paddingTop: 'var(--half-leading)',
    paddingBottom: 'var(--half-leading)',
  },
  // make sure selectionMatch inside searchMatch doesn't have a background colour
  '.cm-searchMatch .cm-selectionMatch': {
    backgroundColor: 'transparent !important',
  },
})
