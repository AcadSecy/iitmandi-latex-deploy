import { describe, expect, it } from 'vitest'
import UserSettingsHelper from '../../../../../app/src/Features/Project/UserSettingsHelper.mjs'

describe('admin initial theme mapping', () => {
  it.each([
    ['light-', 'light'],
    ['', 'dark'],
    ['system', 'system'],
  ])('maps %j to %s', (setting, expected) => {
    expect(UserSettingsHelper.getInitialTheme(setting)).toBe(expected)
  })
})
