import { watchReadingAges } from '../capacity-freshness'

const rule = document.querySelector<HTMLElement>(
  '[data-capacity-stale-after-seconds]'
)
const staleAfterSeconds = Number(rule?.dataset.capacityStaleAfterSeconds)
if (staleAfterSeconds > 0) watchReadingAges(document, staleAfterSeconds)
