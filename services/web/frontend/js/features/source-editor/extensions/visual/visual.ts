import {
  Compartment,
  EditorState,
  Extension,
  StateEffect,
  StateField,
  TransactionSpec,
} from '@codemirror/state'
import { visualHighlightStyle, visualTheme } from './visual-theme'
import { atomicDecorations } from './atomic-decorations'
import { markDecorations } from './mark-decorations'
import importOverleafModules from '../../../../../macros/import-overleaf-module.macro'
import { EditorView, ViewPlugin } from '@codemirror/view'
import { visualKeymap } from './visual-keymap'
import { mousedown, mouseDownEffect } from './selection'
import { clickOutOfWidget } from './click-out-of-widget'
import { forceParsing, syntaxTree } from '@codemirror/language'
import { hasLanguageLoadedEffect } from '../language'
import { restoreScrollPosition } from '../scroll-position'
import { listItemMarker } from './list-item-marker'
import { pasteHtml } from './paste-html'
import { typedSigns } from './typed-signs'
import { commandTooltip } from '../command-tooltip'
import { tableGeneratorTheme } from './table-generator'
import { documentChanges } from '../../components/table-generator/document-changes'
import { debugConsole } from '@/utils/debugging'
import { getFileExtension } from '../../utils/file'

// Module-provided visual editors registered via the
// `sourceEditorVisualExtensions` hook. Module exposes `getExtensions(ext)`,
// returning the visual-mode extensions for that file extension. A module match takes precedence
// over the LaTeX fallback
const moduleVisualExtensionProviders: Array<{
  import: { getExtensions: (ext: string) => Extension }
}> = importOverleafModules('sourceEditorVisualExtensions')

const visualConf = new Compartment()

export const toggleVisualEffect = StateEffect.define<boolean>()

const visualState = StateField.define<boolean>({
  create() {
    return false
  },
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(toggleVisualEffect)) {
        return effect.value
      }
    }
    return value
  },
})

const configureVisualExtensions = (showVisual: boolean) =>
  showVisual ? sharedVisualExtensions() : []

export const visual = (docName: string, showVisual: boolean): Extension => {
  const extensions = visualModuleExtensions(docName) ?? latexVisualExtensions()

  return [
    visualState.init(() => showVisual),
    visualConf.of(configureVisualExtensions(showVisual)),
    visualOnly(showVisual, extensions),
  ]
}

export const isVisual = (view: EditorView) => {
  return view.state.field(visualState, false) || false
}

export const setVisual = (showVisual: boolean): TransactionSpec => {
  return {
    effects: [
      toggleVisualEffect.of(showVisual),
      visualConf.reconfigure(configureVisualExtensions(showVisual)),
    ],
  }
}

// Loads `extension` only while the editor is in a particular mode, reacting to
// mode switches via `toggleVisualEffect`. `activeWhenVisual` selects which mode:
// `true` for visual-only, `false` for source-only.
const modeOnly = (
  activeWhenVisual: boolean,
  visual: boolean,
  extension: Extension
) => {
  const conf = new Compartment()
  const configure = (visual: boolean) =>
    visual === activeWhenVisual ? extension : []
  return [
    conf.of(configure(visual)),

    // Respond to switching editor modes
    EditorState.transactionExtender.of(tr => {
      for (const effect of tr.effects) {
        if (effect.is(toggleVisualEffect)) {
          return {
            effects: conf.reconfigure(configure(effect.value)),
          }
        }
      }
      return null
    }),
  ]
}

export const visualOnly = (visual: boolean, extension: Extension) =>
  modeOnly(true, visual, extension)

export const sourceOnly = (visual: boolean, extension: Extension) =>
  modeOnly(false, visual, extension)

const parsedAttributesConf = new Compartment()

/**
 * A view plugin which shows the editor content, makes it focusable,
 * and restores the scroll position, once the initial decorations have been applied.
 */
export const showContentWhenParsed = [
  parsedAttributesConf.of([EditorView.editable.of(false)]),
  ViewPlugin.define(view => {
    let destroyed = false
    let fallbackTimer: number | null = null
    let parseTimer: number | null = null
    let showTimer: number | null = null

    const clearTimers = () => {
      if (fallbackTimer !== null) {
        window.clearTimeout(fallbackTimer)
        fallbackTimer = null
      }
      if (parseTimer !== null) {
        window.clearTimeout(parseTimer)
        parseTimer = null
      }
      if (showTimer !== null) {
        window.clearTimeout(showTimer)
        showTimer = null
      }
    }

    const showContent = () => {
      showTimer = null
      fallbackTimer = null
      if (destroyed) {
        return
      }
      view.dispatch(
        {
          effects: parsedAttributesConf.reconfigure([
            EditorView.editorAttributes.of({
              class: 'ol-cm-parsed',
            }),
            EditorView.editable.of(true),
          ]),
        },
        restoreScrollPosition()
      )
      view.focus()
    }

    // already parsed
    if (syntaxTree(view.state).length === view.state.doc.length) {
      showTimer = window.setTimeout(showContent)
      return {
        destroy() {
          destroyed = true
          clearTimers()
        },
      }
    }

    // as a fallback, make sure the content is visible after 5s
    fallbackTimer = window.setTimeout(showContent, 5000)

    let languageLoaded = false

    return {
      update(update) {
        // wait for the language to load before telling the parser to run
        if (!languageLoaded && hasLanguageLoadedEffect(update)) {
          languageLoaded = true
          // in a timeout, as this is already in a dispatch cycle
          parseTimer = window.setTimeout(() => {
            parseTimer = null
            if (destroyed) {
              return
            }
            try {
              // tell the parser to run until the end of the document
              forceParsing(view, view.state.doc.length, Infinity)
              // clear the fallback timeout
              if (fallbackTimer !== null) {
                window.clearTimeout(fallbackTimer)
                fallbackTimer = null
              }
              // show the content, in a timeout so the decorations can build first
              showTimer = window.setTimeout(showContent)
            } catch (err) {
              debugConsole.error(err)
            }
          })
        }
      },
      destroy() {
        destroyed = true
        clearTimers()
      },
    }
  }),
]

/**
 * A transaction extender which scrolls mouse clicks into view, in case decorations have moved the cursor out of view.
 */
const scrollJumpAdjuster = EditorState.transactionExtender.of(tr => {
  // Attach a "scrollIntoView" effect on all mouse selections to adjust for
  // any jumps that may occur when hiding/showing decorations.
  if (!tr.scrollIntoView) {
    for (const effect of tr.effects) {
      if (effect.is(mouseDownEffect) && effect.value === false) {
        return {
          effects: EditorView.scrollIntoView(tr.newSelection.main.head),
        }
      }
    }
  }

  return {}
})

const sharedVisualExtensions = () => [
  visualTheme,
  visualHighlightStyle,
  mousedown,
  clickOutOfWidget,
  scrollJumpAdjuster,
  showContentWhenParsed,
  EditorView.contentAttributes.of({ 'aria-label': 'Visual Editor editing' }),
]

const latexVisualExtensions = (): Extension => [
  listItemMarker,
  atomicDecorations,
  markDecorations, // NOTE: must be after atomicDecorations, so that mark decorations wrap inline widgets
  visualKeymap,
  commandTooltip,
  pasteHtml,
  typedSigns,
  tableGeneratorTheme,
  documentChanges,
]

// Returns the visual-mode extensions provided by a module for the active document
const visualModuleExtensions = (docName: string): Extension | null => {
  const fileExt = getFileExtension(docName)
  if (!fileExt) {
    return null
  }

  for (const provider of moduleVisualExtensionProviders) {
    const result = provider.import.getExtensions(fileExt)
    const extensions = Array.isArray(result) ? result : [result]
    if (extensions.length > 0) {
      return extensions
    }
  }

  return null
}
