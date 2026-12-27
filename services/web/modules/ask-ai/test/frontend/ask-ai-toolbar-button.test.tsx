import { expect } from 'chai'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  CodeMirrorStateContext,
  CodeMirrorViewContext,
} from '@/features/source-editor/components/codemirror-context'
import { ToolbarLayout } from '@/features/source-editor/components/toolbar/toolbar-layout'
import { EditorProviders } from '../../../../test/frontend/helpers/editor-providers'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'

const renderToolbar = (canUseWritefull?: boolean) => {
  const view = new EditorView({
    state: EditorState.create({
      doc: 'Some words here',
      selection: EditorSelection.range(5, 10),
    }),
  })
  render(
    <EditorProviders>
      <CodeMirrorViewContext.Provider value={view}>
        <CodeMirrorStateContext.Provider value={view.state}>
          <ToolbarLayout.Right canUseWritefull={canUseWritefull} />
        </CodeMirrorStateContext.Provider>
      </CodeMirrorViewContext.Provider>
    </EditorProviders>
  )
}

describe('Ask AI in the editor toolbar', function () {
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-splitTestVariants', {
      'writefull-toolbar-migration': 'enabled',
    })
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      askAiUrl: 'https://example.test/?q=',
      askAiName: 'Example',
    })
  })
  afterEach(function () {
    cleanup()
  })

  it('takes the selected text', async function () {
    renderToolbar()
    await screen.findByRole('radio', { name: 'Code' })
    fireEvent.click(screen.getByRole('button', { name: 'Ask AI' }))
    const excerpt = (await screen.findByLabelText(
      'Selected text or error excerpt'
    )) as HTMLTextAreaElement
    expect(excerpt.value).to.equal('words')
  })

  it('is not there for a file that is no text to ask about', async function () {
    renderToolbar(false)
    await screen.findByRole('radio', { name: 'Code' })
    expect(screen.queryByRole('button', { name: 'Ask AI' })).to.equal(null)
  })

  it('is not there when the server has no assistant', async function () {
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...window.metaAttributesCache.get('ol-ExposedSettings'),
      askAiUrl: '',
    })
    renderToolbar()
    await screen.findByRole('radio', { name: 'Code' })
    expect(screen.queryByRole('button', { name: 'Ask AI' })).to.equal(null)
  })
})
