import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { expect } from 'chai'
import fetchMock from 'fetch-mock'
import sinon from 'sinon'
import PdfCompileButton from '../../../../frontend/js/features/pdf-preview/components/pdf-compile-button'
import { DetachCompileContext } from '../../../../frontend/js/shared/context/detach-compile-context'
import { ProjectContext } from '../../../../frontend/js/shared/context/project-context'
import { LayoutContext } from '../../../../frontend/js/shared/context/layout-context'
import { CommandRegistryProvider } from '../../../../frontend/js/features/ide-react/context/command-registry-context'

function renderButton(draft: boolean, compiling = false) {
  return render(
    <DetachCompileContext.Provider
      value={
        {
          animateCompileDropdownArrow: false,
          autoCompile: false,
          compiling,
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

describe('<PdfCompileButton /> waiting in the compile queue', function () {
  const waiting = {
    state: 'waiting',
    position: 1,
    isAutoCompile: false,
    paused: false,
    slots: 8,
    turnSeconds: 60,
  }

  function mockQueue(status: object) {
    fetchMock.get('express:/project/:projectId/compile/queue', {
      ...waiting,
      ...status,
    })
  }

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
  })

  it('says that it waits for another project of the same user, also in the tooltip', async function () {
    mockQueue({ waitingForOwnProject: true })
    renderButton(false, true)

    const button = await screen.findByRole(
      'button',
      { name: /^Waiting for your other project to finish compiling… \d+ s$/ },
      { timeout: 3000 }
    )
    fireEvent.mouseOver(button)
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).to.equal(
      'Waiting for your other project to finish compiling'
    )
  })

  it('gives the position when it waits for other people', async function () {
    mockQueue({ waitingForOwnProject: false })
    renderButton(false, true)

    const button = await screen.findByRole(
      'button',
      { name: /^Queued \(#1\)… \d+ s$/ },
      { timeout: 3000 }
    )
    fireEvent.mouseOver(button)
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).to.contain('Recompile the PDF')
  })

  it('gives the reason in the tooltip of a waiting auto-compile', async function () {
    mockQueue({ isAutoCompile: true, waitingForOwnProject: true })
    renderButton(false, true)

    const button = await screen.findByRole(
      'button',
      { name: 'Compile now (#1)' },
      { timeout: 3000 }
    )
    fireEvent.mouseOver(button)
    const tooltip = await screen.findByRole('tooltip')
    expect(tooltip.textContent).to.equal(
      'Waiting for your other project to finish compiling'
    )
  })
})
