import { beforeEach, describe, expect, it, vi } from 'vitest'
import fs from 'node:fs'
import Path from 'node:path'
import { createRequire } from 'node:module'
import MockRequest from '../helpers/MockRequest.mjs'
import MockResponse from '../helpers/MockResponse.mjs'

// Editor features that ship switched off behind a split test upstream and are
// switched on for this deployment through `splitTestOverrides`.
const ENABLED_EDITOR_FLAGS = [
  'focus-mode',
  'command-palette',
  'chat-edit-delete',
  'word-count-client',
]

const WEB_ROOT = Path.join(import.meta.dirname, '../../../..')
const SPLIT_TEST_HANDLER_PATH =
  '../../../../app/src/Features/SplitTests/SplitTestHandler.mjs'
const require = createRequire(import.meta.url)

function loadSettingsDefaults() {
  const path = require.resolve(Path.join(WEB_ROOT, 'config/settings.defaults'))
  delete require.cache[path]
  return require(path)
}

// The split tests the project page assigns. In Server CE a variant only
// reaches the frontend (`ol-splitTestVariants`) when the project page asks
// for it, whatever splitTestOverrides says.
function splitTestsAssignedOnProjectPage() {
  const source = fs.readFileSync(
    Path.join(WEB_ROOT, 'app/src/Features/Project/ProjectController.mjs'),
    'utf8'
  )
  const match = source.match(/const splitTests = \[([\s\S]*?)\]\.filter/)
  expect(match, 'splitTests list in ProjectController').to.exist
  return [...match[1].matchAll(/'([^']+)'/g)].map(m => m[1])
}

describe('editor feature flag overrides', function () {
  it('switches the editor features on by default', function () {
    const { splitTestOverrides } = loadSettingsDefaults()
    for (const flag of ENABLED_EDITOR_FLAGS) {
      expect(splitTestOverrides[flag], flag).to.equal('enabled')
    }
  })

  it('assigns each overridden editor flag on the project page', function () {
    const assigned = splitTestsAssignedOnProjectPage()
    for (const flag of ENABLED_EDITOR_FLAGS) {
      expect(assigned, flag).to.include(flag)
    }
  })

  describe('SplitTestHandler outside SaaS', function () {
    beforeEach(async function (ctx) {
      const settingsDefaults = loadSettingsDefaults()
      vi.doMock('@overleaf/settings', () => ({
        default: {
          splitTestOverrides: settingsDefaults.splitTestOverrides,
          devToolbar: { enabled: false },
          moduleImportSequence: [],
        },
      }))
      vi.doMock('../../../../app/src/infrastructure/Features', () => ({
        default: { hasFeature: feature => feature !== 'saas' },
      }))
      vi.doMock('../../../../app/src/infrastructure/Modules', () => ({
        default: { promises: { hooks: { fire: vi.fn() } } },
      }))
      vi.doMock('../../../../app/src/Features/User/UserGetter', () => ({
        default: {},
      }))
      vi.doMock('../../../../app/src/Features/User/UserUpdater', () => ({
        default: {},
      }))
      vi.doMock('../../../../app/src/models/SplitTest', () => ({
        SplitTest: {},
      }))
      vi.doMock(
        '../../../../app/src/Features/SplitTests/SplitTestCache',
        () => ({ default: { get: vi.fn() } })
      )
      vi.doMock(
        '../../../../app/src/Features/Analytics/AnalyticsManager',
        () => ({ default: {} })
      )
      vi.doMock(
        '../../../../app/src/Features/SplitTests/SplitTestUserGetter',
        () => ({ default: {} })
      )

      ctx.SplitTestHandler = (await import(SPLIT_TEST_HANDLER_PATH)).default
      ctx.req = new MockRequest(vi)
      ctx.res = new MockResponse(vi)
    })

    it('hands the enabled variant to the frontend', async function (ctx) {
      for (const flag of ENABLED_EDITOR_FLAGS) {
        const assignment = await ctx.SplitTestHandler.promises.getAssignment(
          ctx.req,
          ctx.res,
          flag
        )
        expect(assignment.variant, flag).to.equal('enabled')
        expect(ctx.res.locals.splitTestVariants[flag], flag).to.equal('enabled')
      }
    })

    it('leaves the compile timer flag at its default', async function (ctx) {
      // `show-compile-timer` is not assigned on the project page, so an
      // override would not reach the frontend; the compile button already
      // shows the elapsed and last compile time.
      const assignment = await ctx.SplitTestHandler.promises.getAssignment(
        ctx.req,
        ctx.res,
        'show-compile-timer'
      )
      expect(assignment.variant).to.equal('default')
    })
  })
})
