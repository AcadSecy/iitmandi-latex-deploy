import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  getLoggedInUserId: vi.fn(),
  findById: vi.fn(),
  buildUserSettings: vi.fn(),
  getInitialTheme: vi.fn(),
}))

vi.mock('../../../../../app/src/Features/Authentication/SessionManager.mjs', () => ({
  default: { getLoggedInUserId: mocks.getLoggedInUserId },
}))
vi.mock('../../../../../app/src/Features/Project/UserSettingsHelper.mjs', () => ({
  default: {
    buildUserSettings: mocks.buildUserSettings,
    getInitialTheme: mocks.getInitialTheme,
  },
}))
vi.mock('../../../../../app/src/models/User.mjs', () => ({
  User: { findById: mocks.findById },
}))

const { getInitialTheme } = await import('../../../app/src/AdminThemeHelper.mjs')

describe('AdminThemeHelper', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getLoggedInUserId.mockReturnValue('admin-user')
    mocks.findById.mockResolvedValue({ ace: {}, signUpDate: new Date() })
    mocks.buildUserSettings.mockResolvedValue({ overallTheme: 'system' })
    mocks.getInitialTheme.mockReturnValue('system')
  })

  it('uses the signed-in user settings to resolve the first paint theme', async () => {
    const req = { session: { user: 'admin-user' } }
    const res = {}
    expect(await getInitialTheme(req, res)).toBe('system')
    expect(mocks.findById).toHaveBeenCalledWith('admin-user', 'ace signUpDate')
    expect(mocks.buildUserSettings).toHaveBeenCalledWith(
      req,
      res,
      expect.objectContaining({ ace: {} })
    )
    expect(mocks.getInitialTheme).toHaveBeenCalledWith('system')
  })

  it('follows the system theme when the user record is gone', async () => {
    mocks.findById.mockResolvedValue(null)
    expect(await getInitialTheme({ session: {} }, {})).toBe('system')
    expect(mocks.buildUserSettings).not.toHaveBeenCalled()
  })
})
