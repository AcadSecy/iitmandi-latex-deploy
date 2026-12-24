import { lazy, Suspense } from 'react'
import { expect } from 'chai'
import { render, screen, waitFor } from '@testing-library/react'
import {
  OLModal,
  OLModalBody,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'

describe('<OLModal />', function () {
  it('names the dialog from OLModalTitle using a generated id', function () {
    render(
      <OLModal show onHide={() => {}}>
        <OLModalHeader>
          <OLModalTitle>Example title</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>Body</OLModalBody>
      </OLModal>
    )

    const dialog = screen.getByRole('dialog', { name: 'Example title' })
    const title = screen.getByRole('heading', { name: 'Example title' })
    expect(title.id).to.be.a('string').and.not.be.empty
    expect(dialog.getAttribute('aria-labelledby')).to.equal(title.id)
  })

  it('respects caller-supplied aria-label, aria-labelledby, and title id', function () {
    const { unmount } = render(
      <OLModal show onHide={() => {}} aria-label="Custom label">
        <OLModalHeader>
          <OLModalTitle>Ignored title</OLModalTitle>
        </OLModalHeader>
      </OLModal>
    )
    const labeledDialog = screen.getByRole('dialog', { name: 'Custom label' })
    expect(labeledDialog.getAttribute('aria-labelledby')).to.be.null
    unmount()

    const { unmount: unmount2 } = render(
      <OLModal show onHide={() => {}} aria-labelledby="external-heading">
        <OLModalBody>
          <h2 id="external-heading">External title</h2>
        </OLModalBody>
      </OLModal>
    )
    const labelledByDialog = screen.getByRole('dialog', {
      name: 'External title',
    })
    expect(labelledByDialog.getAttribute('aria-labelledby')).to.equal(
      'external-heading'
    )
    unmount2()

    render(
      <OLModal show onHide={() => {}}>
        <OLModalHeader>
          <OLModalTitle id="explicit-id">Explicit id title</OLModalTitle>
        </OLModalHeader>
      </OLModal>
    )
    const explicitDialog = screen.getByRole('dialog', {
      name: 'Explicit id title',
    })
    expect(explicitDialog.getAttribute('aria-labelledby')).to.equal(
      'explicit-id'
    )
  })

  it('gives the focus back to the editor when the menu entry that opened it is gone', async function () {
    const editor = document.createElement('div')
    editor.className = 'cm-content'
    editor.tabIndex = -1
    const button = document.createElement('button')
    document.body.append(editor, button)
    const modal = (show: boolean) => (
      <OLModal show={show} onHide={() => {}} animation={false}>
        <OLModalBody>
          <button>Inside</button>
        </OLModalBody>
      </OLModal>
    )
    try {
      for (const gone of [false, true]) {
        document.body.append(button)
        button.focus()
        const { rerender, unmount } = render(modal(true))
        await waitFor(() =>
          expect(document.activeElement?.textContent).to.equal('Inside')
        )
        if (gone) button.remove()
        rerender(modal(false))
        await waitFor(() =>
          expect(document.activeElement).to.equal(gone ? editor : button)
        )
        unmount()
      }
    } finally {
      editor.remove()
      button.remove()
    }
  })

  it('does not jump into the editor when another dialog is open, from the file tree, or on a phone', async function () {
    const flush = () => new Promise(resolve => window.setTimeout(resolve, 10))
    const editor = document.createElement('div')
    editor.className = 'cm-content'
    editor.tabIndex = -1
    const fileTree = document.createElement('div')
    fileTree.className = 'file-tree'
    const treeButton = document.createElement('button')
    fileTree.append(treeButton)
    const button = document.createElement('button')
    document.body.append(editor, fileTree, button)
    const modal = (show: boolean) => (
      <OLModal show={show} onHide={() => {}} animation={false}>
        <OLModalBody>
          <button>Inside</button>
        </OLModalBody>
      </OLModal>
    )
    const originalMatchMedia = window.matchMedia
    try {
      // Opened from file tree, trigger removed -> does not jump to editor
      treeButton.focus()
      const treeRender = render(modal(true))
      await waitFor(() =>
        expect(document.activeElement?.textContent).to.equal('Inside')
      )
      treeButton.remove()
      treeRender.rerender(modal(false))
      await flush()
      expect(document.activeElement).to.not.equal(editor)
      treeRender.unmount()

      // Another dialog is open when this one closes -> does not jump to editor
      button.focus()
      const otherDialog = document.createElement('div')
      otherDialog.setAttribute('role', 'dialog')
      otherDialog.setAttribute('aria-modal', 'true')
      const nestedRender = render(modal(true))
      await waitFor(() =>
        expect(document.activeElement?.textContent).to.equal('Inside')
      )
      button.remove()
      document.body.append(otherDialog)
      nestedRender.rerender(modal(false))
      await flush()
      expect(document.activeElement).to.not.equal(editor)
      otherDialog.remove()
      nestedRender.unmount()

      // Phone (pointer: coarse) -> does not jump to editor
      document.body.append(button)
      button.focus()
      window.matchMedia = (query: string) =>
        ({
          matches: query === '(pointer: coarse)',
          media: query,
          addListener() {},
          removeListener() {},
          addEventListener() {},
          removeEventListener() {},
          dispatchEvent: () => false,
          onchange: null,
        }) as MediaQueryList
      const phoneRender = render(modal(true))
      await waitFor(() =>
        expect(document.activeElement?.textContent).to.equal('Inside')
      )
      button.remove()
      phoneRender.rerender(modal(false))
      await flush()
      expect(document.activeElement).to.not.equal(editor)
      phoneRender.unmount()
    } finally {
      window.matchMedia = originalMatchMedia
      editor.remove()
      fileTree.remove()
      button.remove()
    }
  })

  it('does not set a dangling aria-labelledby when there is no OLModalTitle', function () {
    render(
      <OLModal show onHide={() => {}} aria-label="No title dialog">
        <OLModalBody>Content</OLModalBody>
      </OLModal>
    )

    const dialog = screen.getByRole('dialog', { name: 'No title dialog' })
    expect(dialog.getAttribute('aria-labelledby')).to.be.null
  })

  it('wires aria-labelledby once a lazy OLModalTitle mounts', async function () {
    let resolveTitle!: (value: { default: React.ComponentType }) => void
    const LazyTitle = lazy(
      () =>
        new Promise<{ default: React.ComponentType }>(resolve => {
          resolveTitle = resolve
        })
    )

    render(
      <OLModal show onHide={() => {}}>
        <Suspense fallback={<div>Loading...</div>}>
          <LazyTitle />
        </Suspense>
      </OLModal>
    )

    const dialog = screen.getByRole('dialog')
    expect(dialog.getAttribute('aria-labelledby')).to.be.null

    resolveTitle({
      default: () => (
        <OLModalHeader>
          <OLModalTitle>Lazy title</OLModalTitle>
        </OLModalHeader>
      ),
    })

    await waitFor(() => {
      const titled = screen.getByRole('dialog', { name: 'Lazy title' })
      expect(titled.getAttribute('aria-labelledby')).to.be.a('string').and.not
        .be.empty
    })
  })

  it('gives simultaneous OLModalTitle elements distinct ids and keeps the remaining label', function () {
    const ui = (showExtra: boolean) => (
      <OLModal show onHide={() => {}}>
        <OLModalHeader>
          <OLModalTitle>Primary title</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          {showExtra && <OLModalTitle as="h3">Secondary title</OLModalTitle>}
        </OLModalBody>
      </OLModal>
    )

    const { rerender } = render(ui(true))
    const primary = screen.getByRole('heading', { name: 'Primary title' })
    const secondary = screen.getByRole('heading', { name: 'Secondary title' })
    expect(primary.id).to.be.a('string').and.not.be.empty
    expect(secondary.id).to.be.a('string').and.not.be.empty
    expect(primary.id).to.not.equal(secondary.id)

    rerender(ui(false))
    const dialog = screen.getByRole('dialog', { name: 'Primary title' })
    expect(dialog.getAttribute('aria-labelledby')).to.equal(primary.id)
  })

  it('labels nested OLModal dialogs independently', function () {
    render(
      <OLModal show onHide={() => {}}>
        <OLModalHeader>
          <OLModalTitle>Outer dialog</OLModalTitle>
        </OLModalHeader>
        <OLModalBody>
          <OLModal show onHide={() => {}}>
            <OLModalHeader>
              <OLModalTitle>Inner dialog</OLModalTitle>
            </OLModalHeader>
          </OLModal>
        </OLModalBody>
      </OLModal>
    )

    const outer = screen.getByRole('dialog', { name: 'Outer dialog' })
    const inner = screen.getByRole('dialog', { name: 'Inner dialog' })
    const outerTitle = screen.getByRole('heading', { name: 'Outer dialog' })
    const innerTitle = screen.getByRole('heading', { name: 'Inner dialog' })
    expect(outer.getAttribute('aria-labelledby')).to.equal(outerTitle.id)
    expect(inner.getAttribute('aria-labelledby')).to.equal(innerTitle.id)
    expect(outerTitle.id).to.not.equal(innerTitle.id)
  })

  it('renders OLModalTitle safely outside OLModal', function () {
    const { rerender } = render(<OLModalTitle>Standalone title</OLModalTitle>)
    const heading = screen.getByRole('heading', { name: 'Standalone title' })
    expect(heading.getAttribute('id')).to.be.null

    rerender(<OLModalTitle id="standalone-id">Standalone title</OLModalTitle>)
    expect(heading.getAttribute('id')).to.equal('standalone-id')
  })
})
