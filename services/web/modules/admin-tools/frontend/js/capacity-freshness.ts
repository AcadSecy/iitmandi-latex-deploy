// The capacity page is rendered once and does not poll. Without this, a page
// left open keeps showing its readings as fresh long after they were taken.
// Every second, the reading ages are brought up to date, and a reading that
// was fresh when the page loaded is marked stale once it is older than the
// server's stale limit.

const AGE_UNITS: [number, string][] = [
  [86400, 'day'],
  [3600, 'hour'],
  [60, 'minute'],
  [1, 'second'],
]

function plural(count: number, unit: string) {
  return `${count} ${unit}${count === 1 ? '' : 's'}`
}

// Same wording as the age in _capacity-content.pug: the largest unit, and the
// next one when it is not zero ("2 minutes 5 seconds", "1 hour")
export function formatAge(seconds: number) {
  const rest = Math.max(0, Math.floor(seconds))
  const index = AGE_UNITS.findIndex(
    ([unitSeconds]) => rest >= unitSeconds || unitSeconds === 1
  )
  const [unitSeconds, unit] = AGE_UNITS[index]
  const count = Math.floor(rest / unitSeconds)
  const next = AGE_UNITS[index + 1]
  const more = next ? Math.floor((rest - count * unitSeconds) / next[0]) : 0
  return plural(count, unit) + (more > 0 ? ` ${plural(more, next[1])}` : '')
}

const STALE_BADGE = ['bg-warning-light-bg', 'text-warning']
const FRESH_BADGE = ['bg-success']

/**
 * Bring the page's readings up to date with the time it has been open.
 *
 * @returns the number of readings that went stale while the page was open
 */
export function updateReadingAges(
  root: ParentNode,
  staleAfterSeconds: number,
  openSeconds: number
) {
  let expired = 0
  for (const reading of root.querySelectorAll<HTMLElement>(
    '[data-capacity-source]'
  )) {
    // Unavailable sources have no reading to age
    if (!reading.dataset.ageSeconds) continue
    const age = Number(reading.dataset.ageSeconds) + openSeconds
    const ageText = reading.querySelector('[data-capacity-age]')
    if (ageText) ageText.textContent = formatAge(age)
    if (reading.dataset.loadedState !== 'fresh' || age <= staleAfterSeconds)
      continue
    expired++
    if (reading.dataset.state === 'stale') continue
    reading.dataset.state = 'stale'
    const badge = reading.querySelector<HTMLElement>('[data-capacity-badge]')
    if (badge) {
      badge.classList.remove(...FRESH_BADGE)
      badge.classList.add(...STALE_BADGE)
      const label = badge.querySelector('.badge-content') ?? badge
      label.textContent = 'Stale'
    }
    // The figures column of the same section, as the page renders a stale
    // source: "Count (stale)"
    const heading = reading
      .closest('section')
      ?.querySelector<HTMLElement>('[data-capacity-value-heading]')
    if (heading)
      heading.textContent = `${heading.dataset.capacityValueHeading} (stale)`
  }
  const notice = root.querySelector<HTMLElement>('[data-capacity-expired]')
  if (notice) notice.hidden = expired === 0
  return expired
}

/**
 * Update the ages every second from now on.
 *
 * @returns a function that stops the updates
 */
export function watchReadingAges(
  root: ParentNode,
  staleAfterSeconds: number,
  now: () => number = () => performance.now(),
  everyMs = 1000
) {
  const loadedAt = now()
  const update = () =>
    updateReadingAges(
      root,
      staleAfterSeconds,
      Math.floor((now() - loadedAt) / 1000)
    )
  update()
  const timer = setInterval(update, everyMs)
  return () => clearInterval(timer)
}
