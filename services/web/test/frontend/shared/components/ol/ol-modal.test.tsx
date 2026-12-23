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
})
