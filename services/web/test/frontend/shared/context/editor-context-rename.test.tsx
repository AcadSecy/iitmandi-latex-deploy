import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import { fireEvent, screen } from '@testing-library/react'
import { useEditorContext } from '@/shared/context/editor-context'
import { useProjectContext } from '@/shared/context/project-context'
import { renderWithEditorContext } from '../../helpers/render-with-context'

function Rename({ to }: { to: string }) {
  const { renameProject } = useEditorContext()
  const { name } = useProjectContext()
  return (
    <>
      <p>Name: {name}</p>
      <button onClick={() => renameProject(to)}>Rename</button>
    </>
  )
}

describe('renaming the project in the editor', function () {
  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  for (const [answer, words] of [
    [
      {
        status: 400,
        body: 'Project name cannot contain / characters',
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      },
      'Project name cannot contain / characters',
    ],
    [500, 'Please try again in a moment'],
  ] as const) {
    it(`says "${words}" and shows the old name again`, async function () {
      fetchMock.post('express:/project/:projectId/settings', answer)
      renderWithEditorContext(<Rename to="Test/Thesis" />, {
        projectId: 'project123',
      })
      const before = screen.getByText(/^Name:/).textContent
      fireEvent.click(screen.getByRole('button', { name: 'Rename' }))
      await screen.findByText(new RegExp(words.replace('/', '\\/')))
      expect(screen.getByText(/^Name:/).textContent).to.equal(before)
    })
  }
})
