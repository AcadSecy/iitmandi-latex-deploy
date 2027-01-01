import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import { cleanup, fireEvent, render, within } from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import { readProject } from '../../frontend/js/cards'
import StudyView from '../../frontend/js/components/study-view'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)

const NOTES = readProject(
  new Map([
    [
      'main.tex',
      [
        '\\documentclass{article}',
        '\\begin{document}',
        '\\section{Groups}',
        '\\begin{definition}[Group]A <b>set</b> with a \\emph{product}.\\end{definition}',
        '\\begin{theorem}[Lagrange]\\label{l}The order divides.\\end{theorem}',
        '\\begin{proof}Count the cosets.\\end{proof}',
        '\\section{Rings}',
        '\\begin{definition}[Ring]Two operations. See \\ref{l}.\\end{definition}',
        '\\end{document}',
      ].join('\n'),
    ],
  ]),
  'main.tex'
)

describe('revision cards: the dialog', function () {
  beforeEach(function () {
    resetMeta()
    localStorage.clear()
  })
  afterEach(function () {
    cleanup()
    sinon.restore()
    localStorage.clear()
  })

  function renderView() {
    const onShowInNotes = sinon.stub()
    const screen = render(
      <StudyView projectId="p1" notes={NOTES} onShowInNotes={onShowInNotes} />
    )
    const button = (key: string, options?: Record<string, string | number>) =>
      screen.getByRole('button', { name: t(key, options) })
    const click = (key: string, options?: Record<string, string | number>) =>
      fireEvent.click(button(key, options))
    const question = () =>
      screen.container.querySelector('.revision-card-question')!.textContent
    const isFlipped = () =>
      screen.container
        .querySelector('.revision-card')!
        .getAttribute('data-flipped') === 'true'
    const press = (key: string) =>
      fireEvent.keyDown(document.activeElement ?? document.body, { key })
    return { screen, onShowInNotes, button, click, question, isFlipped, press }
  }

  it('asks first, then shows the answer and the proof', function () {
    const { screen, click, question, isFlipped } = renderView()
    expect(question()).to.include('Group')
    expect(isFlipped()).to.equal(false)
    expect(screen.queryByRole('button', { name: t('revision_cards_know') })).to
      .be.null
    click('revision_cards_show_answer')
    expect(isFlipped()).to.equal(true)
    const answer = screen.getByRole('group', {
      name: t('revision_cards_answer_side'),
    })
    // text of the notes stays text
    expect(answer.textContent).to.include('A <b>set</b> with a product.')
    expect(answer.querySelector('b')).to.equal(null)
    expect(answer.querySelector('em')!.textContent).to.equal('product')
    click('revision_cards_next')
    click('revision_cards_show_answer')
    screen.getByText('Count the cosets.')
    click('revision_cards_next')
    // a reference shows the name of the statement
    expect(
      screen.container.querySelector('.latex-reference')!.textContent
    ).to.equal('Lagrange')
  })

  it('works with the keys alone, to the end of the round', function () {
    const { screen, question, isFlipped, press } = renderView()
    press(' ')
    expect(isFlipped()).to.equal(true)
    press(' ')
    expect(isFlipped()).to.equal(false)
    press('ArrowRight')
    expect(question()).to.include('Lagrange')
    press('ArrowLeft')
    expect(question()).to.include('Group')
    // no answer before the card is turned
    press('2')
    expect(question()).to.include('Group')
    press(' ')
    press('1')
    for (const name of ['Lagrange', 'Ring', 'Group']) {
      expect(question()).to.include(name)
      press(' ')
      press('2')
    }
    screen.getByText(t('revision_cards_finished'))
    screen.getByRole('button', {
      name: t('revision_cards_practise_missed', { count: 1 }),
    })
  })

  it('does not take Space from a button', function () {
    const { button, isFlipped } = renderView()
    button('revision_cards_choose').focus()
    fireEvent.keyDown(document.activeElement!, { key: ' ' })
    expect(isFlipped()).to.equal(false)
  })

  it('goes on where it stopped', function () {
    const first = renderView()
    first.press(' ')
    first.press('2')
    first.press('ArrowRight')
    cleanup()
    const second = renderView()
    expect(second.question()).to.include('Ring')
    second.screen.getByText(
      t('revision_cards_known_of', { known: 1, total: 3 })
    )
  })

  it('learns only the kinds and sections that are chosen', function () {
    const { screen, click, question } = renderView()
    click('revision_cards_choose')
    const kinds = screen.getByRole('group', { name: t('revision_cards_kinds') })
    fireEvent.click(
      within(kinds).getByRole('button', { name: /Theorem/, pressed: true })
    )
    fireEvent.click(screen.getByRole('checkbox', { name: /Groups/ }))
    click('revision_cards_start', { count: 1 })
    expect(question()).to.include('Ring')
    click('revision_cards_choose')
    click('revision_cards_no_section')
    expect(
      (
        screen.getByRole('button', {
          name: t('revision_cards_nothing_chosen'),
        }) as HTMLButtonElement
      ).disabled
    ).to.equal(true)
  })

  it('opens the place in the notes', function () {
    const { click, onShowInNotes } = renderView()
    click('revision_cards_show_answer')
    click('revision_cards_show_in_notes')
    expect(onShowInNotes).to.have.been.calledOnceWith('main.tex', 4)
  })
})
