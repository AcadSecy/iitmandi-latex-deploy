import { expect } from 'chai'
import { cleanup, render, waitFor } from '@testing-library/react'
import { EditorView } from '@codemirror/view'
import { MentionsInput } from '@/shared/components/mentions-input'
import { ProjectContext } from '@/shared/context/project-context'
import { mockProject } from '../../features/source-editor/helpers/mock-project'

describe('<MentionsInput />', function () {
  afterEach(function () {
    cleanup()
  })

  it('sets auto direction separately for each line of a mixed comment', async function () {
    const projectValue = {
      project: mockProject(),
    } as unknown as React.ContextType<typeof ProjectContext>
    const { container } = render(
      <ProjectContext.Provider value={projectValue}>
        <MentionsInput
          initialValue={'مقدمة (١) کتاب\u200cخانه\nहिंदी क्ष\u200dत्र १'}
          onSubmit={() => {}}
        />
      </ProjectContext.Provider>
    )

    const host = container.firstElementChild as HTMLElement
    await waitFor(() => {
      const editor = host.shadowRoot!.querySelector<HTMLElement>('.cm-editor')!
      const view = EditorView.findFromDOM(editor)!
      const lines = host.shadowRoot?.querySelectorAll('.cm-line')
      expect(view.contentDOM.dir).to.equal('auto')
      expect(view.state.facet(EditorView.perLineTextDirection)).to.equal(true)
      expect(
        Array.from(lines!, line => line.getAttribute('dir'))
      ).to.deep.equal(['auto', 'auto'])
    })
  })
})
