import { expect } from 'chai'
import { fireEvent, render, screen, within } from '@testing-library/react'
import { ColorPicker } from '../../../../../frontend/js/features/project-list/components/color-picker/color-picker'
import { ColorPickerProvider } from '../../../../../frontend/js/features/project-list/context/color-picker-context'

describe('<ColorPicker />', function () {
  it('lets a colour be chosen by keyboard, and toggles the custom picker button', function () {
    render(
      <ColorPickerProvider>
        <ColorPicker />
      </ColorPickerProvider>
    )

    const colours = within(screen.getByRole('group', { name: 'Tag color' }))
    const purple = colours.getByRole('button', { name: /^Purple/ })
    fireEvent.keyDown(purple, { key: ' ' })
    expect(purple.getAttribute('aria-pressed')).to.equal('true')
    expect(
      colours
        .getAllByRole('button')
        .filter(button => button.getAttribute('aria-pressed') === 'true')
    ).to.have.length(1)

    const customButton = colours.getByRole('button', {
      name: 'Choose a custom color',
    })
    expect(customButton.getAttribute('aria-expanded')).to.equal('false')
    fireEvent.keyDown(customButton, { key: 'Enter' })
    expect(customButton.getAttribute('aria-expanded')).to.equal('true')
  })
})
