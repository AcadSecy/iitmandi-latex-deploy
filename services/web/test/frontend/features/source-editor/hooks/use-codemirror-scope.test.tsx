import Module from 'node:module'
import { expect } from 'chai'
import sinon from 'sinon'
import { act, render } from '@testing-library/react'
import { ErrorBoundary } from 'react-error-boundary'
import { EditorState, StateEffect, TransactionSpec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import * as keybindingsModule from '@/features/source-editor/extensions/keybindings'
import * as themeModule from '@/features/source-editor/extensions/theme'
import { useUserSettingsContext } from '@/shared/context/user-settings-context'
import { EditorProviders } from '../../../helpers/editor-providers'
import { resetMeta } from '../../../helpers/reset-meta'

function loadUseCodeMirrorScope() {
  const mod = Module as unknown as {
    _load: (request: string, parent: unknown, isMain: boolean) => unknown
  }
  const originalLoad = mod._load
  // HunspellManager uses import.meta.url (native ESM worker import), which mocha's CJS loader cannot resolve.
  mod._load = function (request: string, parent: unknown, isMain: boolean) {
    if (
      request.includes('use-hunspell') ||
      request.includes('HunspellManager')
    ) {
      return { useHunspell: () => undefined }
    }
    return originalLoad.call(this, request, parent, isMain)
  }
  try {
    return (
      require('@/features/source-editor/hooks/use-codemirror-scope') as typeof import('@/features/source-editor/hooks/use-codemirror-scope')
    ).default
  } finally {
    mod._load = originalLoad
  }
}

const useCodeMirrorScope = loadUseCodeMirrorScope()

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>(res => {
    resolve = res
  })
  return { promise, resolve }
}

const modeEffect = StateEffect.define<string>()

function ScopeHarness({
  view,
  onSetMode,
}: {
  view: EditorView
  onSetMode: (fn: (mode: 'default' | 'vim' | 'emacs') => void) => void
}) {
  useCodeMirrorScope(view)
  const { setUserSettings } = useUserSettingsContext()
  onSetMode(mode => {
    setUserSettings(settings => ({ ...settings, mode }))
  })
  return null
}

describe('useCodeMirrorScope keybindings race', function () {
  let view: EditorView
  let container: HTMLElement
  let appliedModes: string[]
  let setKeybindingsStub: sinon.SinonStub
  let setEditorThemeStub: sinon.SinonStub

  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    container = document.createElement('div')
    document.body.appendChild(container)
    appliedModes = []
    setEditorThemeStub = sinon.stub(themeModule, 'setEditorTheme').resolves({})
    view = new EditorView({
      state: EditorState.create({ doc: 'hello' }),
      parent: container,
      dispatchTransactions(trs) {
        for (const tr of trs) {
          for (const effect of tr.effects) {
            if (effect.is(modeEffect)) {
              appliedModes.push(effect.value)
            }
          }
        }
        view.update(trs)
      },
    })
  })

  afterEach(function () {
    setKeybindingsStub?.restore()
    setEditorThemeStub?.restore()
    view?.destroy()
    container?.remove()
  })

  it('ignores a slow vim keybindings load after switching back to default', async function () {
    const vimLoad = deferred<TransactionSpec>()
    const defaultSpec = (): TransactionSpec => ({
      effects: modeEffect.of('default'),
    })
    setKeybindingsStub = sinon
      .stub(keybindingsModule, 'setKeybindings')
      .callsFake(mode => {
        if (mode === 'vim') {
          return vimLoad.promise
        }
        return Promise.resolve(defaultSpec())
      })

    let setMode!: (mode: 'default' | 'vim' | 'emacs') => void
    render(
      <EditorProviders
        scope={{ editor: { sharejs_doc: null } }}
        userSettings={{ mode: 'default' }}
      >
        <ErrorBoundary fallback={null}>
          <ScopeHarness
            view={view}
            onSetMode={fn => {
              setMode = fn
            }}
          />
        </ErrorBoundary>
      </EditorProviders>
    )

    act(() => {
      setMode('vim')
    })
    act(() => {
      setMode('default')
    })

    // Let default resolve and dispatch its timeout
    await new Promise(resolve => window.setTimeout(resolve, 20))
    expect(appliedModes.at(-1)).to.equal('default')

    // Now the stale vim load finishes
    vimLoad.resolve({ effects: modeEffect.of('vim') })
    await new Promise(resolve => window.setTimeout(resolve, 20))

    expect(appliedModes.at(-1)).to.equal('default')
    expect(appliedModes).to.not.include('vim')
  })
})
