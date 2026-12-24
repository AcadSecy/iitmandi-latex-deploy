import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'
import PdfCompileButton from '../../../../frontend/js/features/pdf-preview/components/pdf-compile-button'
import { DetachCompileContext } from '../../../../frontend/js/shared/context/detach-compile-context'
import { ProjectContext } from '../../../../frontend/js/shared/context/project-context'
import { LayoutContext } from '../../../../frontend/js/shared/context/layout-context'
import { CommandRegistryProvider } from '../../../../frontend/js/features/ide-react/context/command-registry-context'

function renderButton(draft: boolean) {
  return render(
    <DetachCompileContext.Provider
      value={
        {
          animateCompileDropdownArrow: false,
          autoCompile: false,
          compiling: false,
          draft,
          hasChanges: false,
          setAutoCompile: sinon.stub(),
          setDraft: sinon.stub(),
          setStopOnFirstError: sinon.stub(),
          setStopOnValidationError: sinon.stub(),
          stopOnFirstError: false,
          stopOnValidationError: true,
          startCompile: sinon.stub(),
          stopCompile: sinon.stub(),
          recompileFromScratch: sinon.stub(),
          isNetworkStalled: false,
        } as any
      }
    >
      <ProjectContext.Provider value={{ projectId: 'p1' } as any}>
        <LayoutContext.Provider value={{ detachRole: 'none' } as any}>
          <CommandRegistryProvider>
            <PdfCompileButton />
          </CommandRegistryProvider>
        </LayoutContext.Provider>
      </ProjectContext.Provider>
    </DetachCompileContext.Provider>
  )
}

describe('<PdfCompileButton /> draft indicator', function () {
  it('shows a Draft badge with a tooltip explaining pictures are left out when draft is on', async function () {
    renderButton(true)

    const badge = screen.getByText('Draft')
    fireEvent.mouseOver(badge)

    await screen.findByText(/pictures are left out/i)
  })

  it('hides the Draft badge when draft is off', function () {
    renderButton(false)

    expect(screen.queryByText('Draft')).to.not.exist
  })

  it('opens the Draft tooltip on keyboard focus as a non-live note and dismisses on Escape', async function () {
    renderButton(true)

    const indicator = screen.getByRole('note', {
      name: /pictures are left out/i,
    })
    expect(indicator.tabIndex).to.equal(0)

    fireEvent.focus(indicator)
    await screen.findByRole('tooltip')

    fireEvent.keyDown(document, { key: 'Escape' })
    await waitFor(() => {
      expect(screen.queryByRole('tooltip')).to.not.exist
    })
  })
})
