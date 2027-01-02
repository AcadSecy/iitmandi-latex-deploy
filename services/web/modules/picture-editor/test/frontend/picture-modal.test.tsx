import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import PictureModal, {
  ProjectPicture,
} from '../../frontend/js/components/picture-modal'
import { bytesText } from '../../frontend/js/components/picture-workshop'
import type { IncludeTarget } from '../../frontend/js/include-target'
import { fakeCanvas } from './fake-canvas'

const t = (key: string, options?: Record<string, string>) =>
  i18n.t(key, options)

const PICTURES: ProjectPicture[] = [
  { path: 'img/pump.jpg', name: 'pump.jpg', url: '/pump' },
  { path: 'shot.png', name: 'shot.png', url: '/shot' },
]
const TEXT = '\\includegraphics[angle=90,width=5cm]{img/pump}'
const TARGET: IncludeTarget = {
  from: 0,
  to: TEXT.length,
  text: TEXT,
  name: 'img/pump',
}

describe('PictureModal', function () {
  let canvas: ReturnType<typeof fakeCanvas>
  beforeEach(function () {
    resetMeta()
    canvas = fakeCanvas()
    sinon.stub(globalThis, 'fetch').callsFake(
      async () =>
        ({
          ok: true,
          blob: async () => new Blob([new Uint8Array(2048)]),
        }) as Response
    )
  })
  afterEach(function () {
    cleanup()
    canvas.restore()
  })

  function open(
    named: ProjectPicture | null,
    target: IncludeTarget | null,
    pictures = PICTURES
  ) {
    const onSave = sinon
      .stub()
      .resolves({ path: 'img/pump-edited.jpg', used: true })
    const onClose = sinon.stub()
    const screen = render(
      <PictureModal
        pictures={pictures}
        named={named}
        isLooking={false}
        target={target}
        onSave={onSave}
        onClose={onClose}
      />
    )
    const press = (name: string) =>
      fireEvent.click(screen.getByRole('button', { name }))
    const save = () =>
      screen.getByRole('button', {
        name: t('picture_editor_save'),
      }) as HTMLButtonElement
    return { screen, onSave, onClose, press, save }
  }

  it('opens the picture at the cursor, turns it and saves it', async function () {
    const { screen, onSave, onClose, press, save } = open(PICTURES[0], TARGET)
    await screen.findByTestId('picture-canvas')
    expect(save().disabled).to.equal(true)
    press(t('picture_editor_turn_right'))
    expect(save().disabled).to.equal(false)
    // turned by hand, so the angle in the text has to go
    screen.getByText(/angle=90/)
    fireEvent.click(save())
    await waitFor(() => expect(onClose.calledOnce).to.equal(true))
    const [file, extension, picture, use, change] = onSave.firstCall.args
    expect(file).to.be.instanceOf(Blob)
    expect(extension).to.equal('jpg')
    expect(picture).to.equal(PICTURES[0])
    expect(use).to.equal(true)
    expect(change).to.deep.equal({
      isSame: true,
      isCropped: false,
      isTurned: true,
    })
    expect(canvas.files[canvas.files.length - 1].canvas).to.not.equal(undefined)
  })

  it('draws a text with the keyboard and takes it back', async function () {
    const { screen, press, save } = open(PICTURES[0], TARGET)
    await screen.findByTestId('picture-canvas')
    press(t('picture_editor_mode_draw'))
    press(t('picture_editor_mark_text'))
    const overlay = screen.getByTestId('picture-overlay')
    fireEvent.keyDown(overlay, { key: 'Enter' })
    fireEvent.change(screen.getByLabelText(t('picture_editor_words')), {
      target: { value: 'Valve' },
    })
    fireEvent.click(save())
    await waitFor(() =>
      expect(
        canvas.files.some(({ words }) => words.includes('Valve'))
      ).to.equal(true)
    )
    fireEvent.keyDown(overlay, { key: 'Delete' })
    expect(screen.queryByLabelText(t('picture_editor_words'))).to.equal(null)
  })

  it('crops with the keyboard', async function () {
    const { screen, press, save } = open(PICTURES[0], TARGET)
    await screen.findByTestId('picture-canvas')
    press(t('picture_editor_shape_free'))
    fireEvent.keyDown(screen.getByTestId('picture-overlay'), {
      key: 'ArrowLeft',
      shiftKey: true,
    })
    expect(save().disabled).to.equal(false)
    press(t('undo'))
    expect(save().disabled).to.equal(true)
  })

  it('offers the pictures of the project, and a new figure', async function () {
    const { screen, press } = open(null, null)
    press('shot.png')
    await screen.findByTestId('picture-canvas')
    const use = screen.getByLabelText(
      t('picture_editor_use_figure')
    ) as HTMLInputElement
    expect(use.checked).to.equal(true)
  })

  it('does not replace another picture without being asked', async function () {
    const other = {
      ...TARGET,
      name: 'plot.pdf',
      text: '\\includegraphics{plot.pdf}',
    }
    const { screen, press } = open(null, other)
    screen.getByText(t('picture_editor_not_photo', { name: 'plot.pdf' }))
    press('shot.png')
    await screen.findByTestId('picture-canvas')
    const use = screen.getByLabelText(
      t('picture_editor_use_instead', { name: 'plot.pdf' })
    ) as HTMLInputElement
    expect(use.checked).to.equal(false)
  })

  it('says where the picture is when the text has changed', async function () {
    const { screen, onSave, onClose, press, save } = open(PICTURES[0], TARGET)
    onSave.resolves({ path: 'img/pump-edited.jpg', used: false })
    await screen.findByTestId('picture-canvas')
    press(t('picture_editor_turn_left'))
    fireEvent.click(save())
    await screen.findByText(/img\/pump-edited\.jpg/)
    expect(onClose.called).to.equal(false)
  })

  it('keeps the work when saving fails', async function () {
    const { screen, onSave, press, save } = open(PICTURES[0], TARGET)
    onSave.rejects(new Error('offline'))
    await screen.findByTestId('picture-canvas')
    press(t('picture_editor_turn_left'))
    fireEvent.click(save())
    await screen.findByText(t('generic_something_went_wrong'))
    screen.getByTestId('picture-canvas')
  })

  it('says so when there is no picture', function () {
    open(null, null, []).screen.getByText(t('picture_editor_none'))
  })

  it('writes sizes in a short way', function () {
    expect(bytesText(409_600, 'en')).to.equal('410 KB')
    expect(bytesText(4_210_000, 'en')).to.equal('4.2 MB')
  })
})
