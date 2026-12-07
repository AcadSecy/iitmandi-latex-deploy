import { expect } from 'chai'
import sinon from 'sinon'
import {
  formatAge,
  updateReadingAges,
  watchReadingAges,
} from '../../frontend/js/capacity-freshness'

// The attributes _capacity-content.pug renders for each source and its table
function reading(name: string, state: string, ageSeconds?: number) {
  const age = ageSeconds === undefined ? '' : `data-age-seconds="${ageSeconds}"`
  return `
    <section>
      <div data-capacity-source="${name}" data-state="${state}" data-loaded-state="${state}" ${age}>
        <p>
          <span class="badge ${state === 'fresh' ? 'bg-success' : 'bg-warning-light-bg text-warning'}" data-capacity-badge>
            <span class="badge-content">${state === 'fresh' ? 'Fresh' : 'Stale'}</span>
          </span>
          Reading age <strong data-capacity-age>${ageSeconds}</strong>
        </p>
      </div>
      <table>
        <thead>
          <tr>
            <th>Reading</th>
            <th data-capacity-value-heading="Count">${state === 'stale' ? 'Count (stale)' : 'Count'}</th>
          </tr>
        </thead>
      </table>
    </section>`
}

describe('capacity reading ages', function () {
  let root: HTMLElement

  beforeEach(function () {
    document.body.innerHTML = `
      <main>
        <div hidden data-capacity-expired>Readings not refreshed</div>
        ${reading('editors', 'fresh', 10)}
        ${reading('compiles', 'fresh', 25)}
        ${reading('storage', 'stale', 125)}
        <section>
          <div data-capacity-source="other" data-state="unavailable" data-loaded-state="unavailable"></div>
        </section>
      </main>`
    root = document.querySelector('main')!
  })

  afterEach(function () {
    document.body.innerHTML = ''
  })

  const source = (name: string) =>
    root.querySelector<HTMLElement>(`[data-capacity-source="${name}"]`)!
  const age = (name: string) =>
    source(name).querySelector('[data-capacity-age]')!.textContent
  const badge = (name: string) =>
    source(name).querySelector<HTMLElement>('[data-capacity-badge]')!
  const notice = () =>
    root.querySelector<HTMLElement>('[data-capacity-expired]')!
  const heading = (name: string) =>
    source(name)
      .closest('section')!
      .querySelector('[data-capacity-value-heading]')!.textContent

  it('words ages with the largest unit and the next one when not zero', function () {
    expect(formatAge(0)).to.equal('0 seconds')
    expect(formatAge(1)).to.equal('1 second')
    expect(formatAge(59.9)).to.equal('59 seconds')
    expect(formatAge(60)).to.equal('1 minute')
    expect(formatAge(125)).to.equal('2 minutes 5 seconds')
    expect(formatAge(3600)).to.equal('1 hour')
    expect(formatAge(3605)).to.equal('1 hour')
    expect(formatAge(3661)).to.equal('1 hour 1 minute')
    expect(formatAge(90061)).to.equal('1 day 1 hour')
    expect(formatAge(-5)).to.equal('0 seconds')
  })

  it('keeps readings fresh until they pass the stale limit', function () {
    expect(updateReadingAges(root, 30, 5)).to.equal(0)
    expect(age('editors')).to.equal('15 seconds')
    expect(age('compiles')).to.equal('30 seconds')
    expect(source('compiles').dataset.state).to.equal('fresh')
    expect(badge('compiles').textContent!.trim()).to.equal('Fresh')
    expect(heading('compiles')).to.equal('Count')
    expect(notice().hidden).to.equal(true)
  })

  it('marks a fresh reading stale once the open page makes it too old', function () {
    expect(updateReadingAges(root, 30, 6)).to.equal(1)
    expect(source('compiles').dataset.state).to.equal('stale')
    expect(badge('compiles').textContent!.trim()).to.equal('Stale')
    expect(badge('compiles').classList.contains('bg-success')).to.equal(false)
    expect(badge('compiles').classList.contains('bg-warning-light-bg')).to.equal(
      true
    )
    expect(heading('compiles')).to.equal('Count (stale)')
    expect(source('editors').dataset.state).to.equal('fresh')
    expect(heading('editors')).to.equal('Count')
    expect(notice().hidden).to.equal(false)

    expect(updateReadingAges(root, 30, 21)).to.equal(2)
    expect(source('editors').dataset.state).to.equal('stale')
    expect(heading('editors')).to.equal('Count (stale)')
    expect(heading('compiles')).to.equal('Count (stale)')
    expect(age('editors')).to.equal('31 seconds')
  })

  it('ages a reading that was already stale without counting it as expired', function () {
    expect(updateReadingAges(root, 30, 60)).to.equal(2)
    expect(age('storage')).to.equal('3 minutes 5 seconds')
    expect(source('storage').dataset.state).to.equal('stale')
    expect(heading('storage')).to.equal('Count (stale)')
  })

  it('leaves an unavailable source without an age', function () {
    updateReadingAges(root, 30, 60)
    expect(source('other').dataset.state).to.equal('unavailable')
    expect(source('other').textContent!.trim()).to.equal('')
  })

  describe('while the page stays open', function () {
    let clock: sinon.SinonFakeTimers

    beforeEach(function () {
      clock = sinon.useFakeTimers()
    })

    afterEach(function () {
      clock.restore()
    })

    it('updates every second from the time the page loaded', function () {
      let now = 1000
      const stop = watchReadingAges(root, 30, () => now)
      expect(age('compiles')).to.equal('25 seconds')
      now += 5999
      clock.tick(1000)
      expect(age('compiles')).to.equal('30 seconds')
      expect(source('compiles').dataset.state).to.equal('fresh')
      now += 1
      clock.tick(1000)
      expect(age('compiles')).to.equal('31 seconds')
      expect(source('compiles').dataset.state).to.equal('stale')
      expect(notice().hidden).to.equal(false)
      stop()
      now += 60000
      clock.tick(1000)
      expect(age('compiles')).to.equal('31 seconds')
    })
  })
})
