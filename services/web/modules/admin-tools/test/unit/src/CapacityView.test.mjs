import { describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import pug from 'pug'
import globby from 'globby'
import { JSDOM } from 'jsdom'
import {
  formatAge,
  updateReadingAges,
} from '../../../frontend/js/capacity-freshness.ts'

it('precompiles admin entrypoints with unique app metadata and excludes content partials', async () => {
  vi.doMock('@overleaf/settings', () => ({
    default: { viewIncludes: {}, debugPugTemplates: false },
  }))
  const Views = (
    await import('../../../../../app/src/infrastructure/Views.mjs')
  ).default
  // Same entrypoint selection used by the image's Views precompile step.
  const files = globby.sync('modules/admin-tools/app/views/**/*.pug', {
    onlyFiles: true,
    concurrency: 1,
    ignore: ['**/_*.pug', '**/_*/**'],
  })
  expect(files.some(file => path.basename(file) === 'capacity.pug')).toEqual(
    true
  )
  expect(
    files.some(file => path.basename(file) === '_capacity-content.pug')
  ).toEqual(false)
  for (const file of files) {
    const compiled = pug.compileFileClient(file, Views.PUG_COMPILE_ARGUMENTS)
    const meta = Views._findAllMetaTags(compiled)
    expect(meta.found.length, file).toBeGreaterThan(0)
    expect(meta.duplicates, file).toEqual([])
  }
})

describe('stale and unavailable readings on the page', () => {
  // Relative to services/web, like the entrypoint list above
  const view = path.resolve(
    'modules/admin-tools/app/views/_capacity-content.pug'
  )
  const measuredAt = Date.UTC(2026, 11, 7, 8, 0, 0)
  const reading = (state, ageSeconds, data, reason = null) => ({
    state,
    reason,
    ageSeconds,
    measuredAt: ageSeconds === null ? null : measuredAt,
    durationMs: ageSeconds === null ? null : 0.5,
    data,
  })
  const editors = {
    enabled: true,
    holding: 3,
    waiting: 2,
    limit: 50,
    baseLimit: 50,
    maxLimit: 200,
  }
  const compiles = {
    enabled: true,
    slots: 8,
    running: 2,
    queued: 1,
    paused: 0,
  }
  const storage = {
    totalBytes: 1000,
    usedBytes: 600,
    availableBytes: 350,
    reserveBytes: 100,
    headroomBytes: 250,
    quotaBaseMB: 500,
    quotaMaxMB: 5000,
  }
  function render(sources) {
    const html = pug.renderFile(view, {
      translate: key => key,
      windowMinutes: 15,
      snapshot: {
        sampledAt: measuredAt + 125000,
        cacheSeconds: 15,
        staleAfterSeconds: 30,
        timeoutSeconds: 1.5,
        collectionMs: 1.2,
        editors: reading('fresh', 10, editors),
        compiles: reading('fresh', 25, compiles),
        storage: reading('fresh', 0, storage),
        trends: {
          start: measuredAt,
          end: measuredAt + 60000,
          recordedSince: measuredAt,
          totals: {
            success: 0,
            failure: 0,
            timeout: 0,
            stopped: 0,
            other: 0,
          },
          buckets: [],
        },
        ...sources,
      },
    })
    return new JSDOM(html).window.document
  }
  const source = (document, name) =>
    document.querySelector(`[data-capacity-source="${name}"]`)
  const text = element => element.textContent.replace(/\s+/g, ' ').trim()
  // The figures column heading of a source's table
  const heading = (document, name) =>
    text(
      document.querySelector(
        `[aria-labelledby="capacity-${name}"] [data-capacity-value-heading]`
      )
    )
  // Title and message of each notification inside an element
  const notices = element =>
    [...element.querySelectorAll('.notification-content')].map(notice => ({
      title: text(notice.querySelector('b')),
      message: [...notice.querySelectorAll('p.mb-0, li')].map(text),
    }))

  it('shows every reading age and no warning when all are fresh', () => {
    const document = render()
    expect(text(source(document, 'editors'))).toContain(
      'Fresh Reading age 10 seconds (measured'
    )
    expect(source(document, 'compiles').dataset).toMatchObject({
      state: 'fresh',
      ageSeconds: '25',
    })
    expect(text(document.body)).not.toContain('not current')
    expect(heading(document, 'editors')).toEqual('Count')
    expect(heading(document, 'storage')).toEqual('Amount')
    expect(document.querySelectorAll('.notification')).toHaveLength(1)
    expect(document.querySelector('[data-capacity-expired]').hidden).toBe(true)
  })

  it('marks a stale source, says why, and keeps its last figures apart', () => {
    const document = render({
      editors: reading('stale', 125, editors, 'timeout'),
    })
    const editorsSource = source(document, 'editors')
    expect(editorsSource.dataset.state).toEqual('stale')
    expect(text(editorsSource)).toContain(
      'Stale Reading age 2 minutes 5 seconds (measured 7 Dec 2026, 13:30:00 IST).'
    )
    expect(notices(editorsSource)).toEqual([
      {
        title: 'Stale reading',
        message: [
          'The latest refresh did not finish within 1.5 seconds. The figures below are the last successful reading, not current values.',
        ],
      },
    ])
    const table = document.querySelector(
      '[aria-labelledby="capacity-editors"] table'
    )
    expect(heading(document, 'editors')).toEqual('Count (stale)')
    expect(text(table.querySelector('caption'))).toContain(
      'last successful reading (stale)'
    )
    expect(notices(document.body)[0]).toEqual({
      title: '1 of 3 readings not current',
      message: [
        'Editor places: stale, last successful reading 2 minutes 5 seconds old.',
      ],
    })
    expect(text(source(document, 'compiles'))).toContain('Fresh Reading age')
    expect(notices(source(document, 'compiles'))).toEqual([])
    expect(heading(document, 'compiles')).toEqual('Count')
  })

  it('shows no figures for an unavailable source', () => {
    const document = render({
      storage: reading('unavailable', null, null, 'failed'),
    })
    expect(text(source(document, 'storage').querySelector('p'))).toEqual(
      'Unavailable No reading has succeeded since this web process started.'
    )
    expect(notices(source(document, 'storage'))).toEqual([
      {
        title: 'Measurement unavailable',
        message: [
          'The latest refresh failed. No figures are shown for this source.',
        ],
      },
    ])
    expect(source(document, 'storage').dataset.ageSeconds).toBeUndefined()
    expect(
      document.querySelector('[aria-labelledby="capacity-storage"] table')
    ).toBeNull()
    expect(notices(document.body)[0]).toEqual({
      title: '1 of 3 readings not current',
      message: ['Storage and headroom: unavailable.'],
    })
  })

  it('uses the same age wording as the page script', () => {
    for (const ageSeconds of [0, 1, 59, 60, 125, 3600, 3661, 90061]) {
      const document = render({
        editors: reading('fresh', ageSeconds, editors),
      })
      expect(document.querySelector('[data-capacity-age]').textContent).toEqual(
        formatAge(ageSeconds)
      )
    }
  })

  it('lets the page script age the rendered readings while the page stays open', () => {
    const document = render({
      storage: reading('stale', 125, storage, 'failed'),
    })
    const staleAfter = Number(
      document.querySelector('[data-capacity-stale-after-seconds]').dataset
        .capacityStaleAfterSeconds
    )
    expect(staleAfter).toEqual(30)
    expect(updateReadingAges(document, staleAfter, 4)).toEqual(0)
    expect(document.querySelector('[data-capacity-expired]').hidden).toBe(true)
    expect(updateReadingAges(document, staleAfter, 6)).toEqual(1)
    expect(source(document, 'compiles').dataset.state).toEqual('stale')
    expect(text(source(document, 'compiles'))).toContain(
      'Stale Reading age 31 seconds'
    )
    expect(heading(document, 'compiles')).toEqual('Count (stale)')
    expect(source(document, 'editors').dataset.state).toEqual('fresh')
    expect(heading(document, 'editors')).toEqual('Count')
    expect(text(source(document, 'storage'))).toContain(
      'Reading age 2 minutes 11 seconds'
    )
    expect(heading(document, 'storage')).toEqual('Amount (stale)')
    expect(document.querySelector('[data-capacity-expired]').hidden).toBe(false)
  })
})
