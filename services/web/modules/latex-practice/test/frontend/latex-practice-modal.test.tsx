import { expect } from 'chai'
import sinon from 'sinon'
import i18n from 'i18next'
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import { resetMeta } from '../../../../test/frontend/helpers/reset-meta'
import LatexPracticeModal from '../../frontend/js/components/latex-practice-modal'
import { FORMULAS, LEVELS } from '../../frontend/js/content/formulas'
import { dailyFormulas, dateKey, dayNumber } from '../../frontend/js/daily'
import { setMathJaxLoader } from '../../frontend/js/typeset'
import { startMathJax } from './helpers/mathjax'

const t = (key: string, options?: Record<string, string | number>) =>
  i18n.t(key, options)
const button = (key: string, options?: Record<string, string | number>) =>
  screen.findByRole('button', { name: t(key, options) })
const stored = () =>
  JSON.parse(localStorage.getItem('latex-practice:user-1') ?? '{}')

describe('LatexPracticeModal', function () {
  this.timeout(30000)
  let running: ReturnType<typeof startMathJax>
  let clock: sinon.SinonFakeTimers | undefined

  before(function () {
    running = startMathJax()
    setMathJaxLoader(async () => running.MathJax as any)
  })
  after(function () {
    setMathJaxLoader(null)
    return running.stop()
  })
  beforeEach(function () {
    resetMeta()
    window.metaAttributesCache.set('ol-user_id', 'user-1')
    localStorage.clear()
  })
  afterEach(function () {
    clock?.restore()
    clock = undefined
    cleanup()
    sinon.restore()
    localStorage.clear()
  })

  const open = () => {
    const onHide = sinon.stub()
    render(<LatexPracticeModal onHide={onHide} />)
    return onHide
  }
  const input = () =>
    screen.getByLabelText(
      t('latex_practice_input_label')
    ) as HTMLTextAreaElement
  const write = (value: string) =>
    fireEvent.change(input(), { target: { value } })
  const mode = async (key: string) =>
    fireEvent.click(
      (await screen.findByText(t(key), { selector: 'strong' })).closest(
        'button'
      )!
    )
  const openFirstLevel = async () => {
    await mode('latex_practice_learn')
    fireEvent.click(screen.getByRole('button', { name: /^Powers/ }))
    fireEvent.click(await button('latex_practice_start_level'))
  }

  it('teaches the first level', async function () {
    open()
    await openFirstLevel()
    screen.getByText('Pythagorean theorem')

    write('a^2 + b^2 = c')
    await screen.findByText(
      t('latex_practice_symbols_there', { found: 7, total: 8 })
    )
    write('a^2 + b^2 = c2')
    await screen.findByText(t('latex_practice_look_at_places'))
    write('a^2 + b^2 = c^2 + d')
    await screen.findByText(t('latex_practice_too_much'))
    write('a^{2')
    await screen.findByText(
      t('latex_practice_not_complete', {
        message: 'Extra open brace or missing close brace',
      })
    )
    write('\\fracc')
    await screen.findByText(
      t('latex_practice_unknown_command', { command: '\\fracc' })
    )
    write('\\def\\a{b}')
    await screen.findByText(
      t('latex_practice_not_needed', { command: '\\def' })
    )
    expect(stored().solved).to.be.undefined

    write('b^{2}')
    write('a^{2}+b^{2}=c^{2}')
    await screen.findByText(t('latex_practice_solved'))
    screen.getByText('a^2 + b^2 = c^2')
    expect(stored().solved).to.deep.equal({ pythagoras: 3 })
    expect(stored().badges).to.have.keys('first')
    screen.getByText(t('latex_practice_new_badge'))

    // Enter goes on, with an empty box
    fireEvent.keyDown(input(), { key: 'Enter' })
    screen.getByText('Mass and energy')
    expect(input().value).to.equal('')
  })

  it('gives fewer marks after a hint and after the answer', async function () {
    open()
    await openFirstLevel()
    fireEvent.click(await button('latex_practice_hint'))
    screen.getByText('x^2')
    write('a^2+b^2=c^2')
    await screen.findByText(t('latex_practice_solved'))
    expect(stored().solved.pythagoras).to.equal(2)
    fireEvent.click(await button('latex_practice_next'))

    fireEvent.click(await button('latex_practice_hint'))
    fireEvent.click(await button('latex_practice_show_answer'))
    screen.getByText('E = mc^2')
    write('E=mc^2')
    await screen.findByText(t('latex_practice_solved'))
    expect(stored().solved['mass-energy']).to.equal(1)
  })

  it('ends a level with stars, and comes back to what was skipped', async function () {
    open()
    await openFirstLevel()
    const [level] = LEVELS
    for (const { name } of level.formulas.slice(0, -1)) {
      screen.getByText(name)
      fireEvent.click(await button('latex_practice_skip'))
    }
    const last = level.formulas.at(-1)!
    write(last.tex)
    await screen.findByText(t('latex_practice_solved'))
    fireEvent.click(await button('latex_practice_finish'))
    screen.getByText(
      t('latex_practice_so_many_solved', { solved: 1, total: 6 })
    )
    fireEvent.click(await button('latex_practice_again'))
    fireEvent.click(await button('latex_practice_start_level'))
    for (const { name, tex } of level.formulas.slice(0, -1)) {
      await screen.findByText(name)
      write(tex)
      await screen.findByText(t('latex_practice_solved'))
      fireEvent.keyDown(input(), { key: 'Enter' })
    }
    screen.getByText(t('latex_practice_level_done'))
    screen.getByText(t('latex_practice_stars', { stars: 3 }))
    fireEvent.click(await screen.findByRole('button', { name: 'Indices' }))
    await button('latex_practice_start_level')
  })

  it('writes with the keys at the cursor', async function () {
    open()
    await openFirstLevel()
    write('ab')
    input().setSelectionRange(1, 1)
    fireEvent.click(await button('latex_practice_key_caret'))
    expect(input().value).to.equal('a^b')
    expect(input().selectionStart).to.equal(2)
    write('')
    fireEvent.click(screen.getByRole('button', { name: '\\frac' }))
    expect(input().value).to.equal('\\frac{}{}')
    expect(input().selectionStart).to.equal(6)
  })

  it('plays the five of the day once and shows a result to copy', async function () {
    const writeText = sinon.stub().resolves()
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    })
    const today = dateKey(new Date())
    const formulas = dailyFormulas(today, FORMULAS)
    open()
    await mode('latex_practice_daily')
    for (const [i, { name, tex }] of formulas.entries()) {
      await screen.findByText(name.replaceAll("'", '’'))
      if (i === 1) {
        fireEvent.click(await button('latex_practice_skip'))
        continue
      }
      if (i === 2) fireEvent.click(await button('latex_practice_hint'))
      write(tex)
      await screen.findByText(t('latex_practice_solved'))
      fireEvent.click(
        await button(
          i === 4 ? 'latex_practice_see_result' : 'latex_practice_next'
        )
      )
    }
    screen.getByText(t('latex_practice_daily_done'))
    fireEvent.click(await button('latex_practice_copy_result'))
    await button('copied')
    const text: string = writeText.firstCall.args[0]
    expect(text).to.match(
      new RegExp(
        `^LaTeX practice, day ${dayNumber(today)}: 11 of 15 in 0:\\d\\d\n`
      )
    )
    expect(text).to.include('\n🟩🟩🟩\n⬛⬛⬛\n🟨🟨⬜\n🟩🟩🟩\n🟩🟩🟩\n')
    expect(text.endsWith(window.location.origin)).to.be.true
    expect(stored().daily.marks).to.deep.equal([3, 0, 2, 3, 3])

    // the result is still there later, and cannot be played again
    fireEvent.click(await button('back'))
    screen.getByText(t('latex_practice_daily_see_result'))
    await mode('latex_practice_daily')
    screen.getByText(t('latex_practice_daily_done'))
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: undefined,
    })
  })

  it('counts points in a sprint until the time is over', async function () {
    clock = sinon.useFakeTimers({
      now: new Date(2027, 0, 5, 12),
      toFake: ['Date'],
    })
    open()
    await mode('latex_practice_sprint')
    fireEvent.click(await button('latex_practice_start'))
    expect(
      screen.queryByRole('button', { name: t('latex_practice_hint') })
    ).to.equal(null)
    let points = 0
    for (let i = 0; i < 4; i++) {
      const name = screen.getByRole('heading', { level: 3 }).textContent
      const formula = FORMULAS.find(f => f.name.replaceAll("'", '’') === name)!
      write(formula.tex)
      await screen.findByText(t('latex_practice_solved'))
      points += formula.difficulty * 10 * (i === 3 ? 2 : 1)
      screen.getByText(t('latex_practice_points', { points }))
      fireEvent.keyDown(input(), { key: 'Enter' })
    }
    fireEvent.click(await button('latex_practice_skip'))
    clock.tick(181000)
    await screen.findByText(t('latex_practice_new_best'))
    screen.getByText(String(points))
    expect(stored().sprint).to.deep.equal({ best: points, runs: 1, combo: 4 })
    expect(within(screen.getByRole('dialog')).queryAllByRole('textbox')).to.be
      .empty
  })

  it('goes one step back with Escape and closes from the start page', async function () {
    const onHide = open()
    await mode('latex_practice_learn')
    fireEvent.keyDown(screen.getByRole('dialog'), {
      key: 'Escape',
      code: 'Escape',
    })
    await screen.findByText(t('latex_practice_intro'))
    expect(onHide).not.to.have.been.called
    fireEvent.keyDown(screen.getByRole('dialog'), {
      key: 'Escape',
      code: 'Escape',
    })
    await waitFor(() => expect(onHide).to.have.been.calledOnce)
  })

  it('shows the badges, and survives broken storage', async function () {
    localStorage.setItem('latex-practice:user-1', '{"solved":[],"badges":7}')
    open()
    fireEvent.click(
      screen.getByRole('button', {
        name: t('latex_practice_badges_won', { won: 0, total: 16 }),
      })
    )
    expect(screen.getAllByRole('listitem')).to.have.length(16)
  })
})
