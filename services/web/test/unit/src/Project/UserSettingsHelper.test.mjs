import { beforeEach, describe, expect, it } from 'vitest'
const modulePath = '../../../../app/src/Features/Project/UserSettingsHelper.mjs'

describe('UserSettingsHelper', function () {
  beforeEach(async function (ctx) {
    ctx.req = { query: {} }
    ctx.res = {}
    ctx.UserSettingsHelper = (await import(modulePath)).default
  })

  describe('overall theme', function () {
    it('should return the overall theme if set', async function (ctx) {
      const user = {
        ace: {
          overallTheme: 'light',
        },
        signUpDate: new Date('2022-01-01'),
      }

      const settings = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        user
      )

      expect(settings.overallTheme).toBe('light')
    })

    it('should return system for new users with no overall theme set', async function (ctx) {
      const user = {
        ace: {},
        signUpDate: new Date('2026-03-16T00:00:00Z'),
      }

      const settings = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        user
      )

      expect(settings.overallTheme).toBe('system')
    })

    it('should return dark for old users with no overall theme set', async function (ctx) {
      const user = {
        ace: {},
        signUpDate: new Date('2025-02-15T00:00:00Z'),
      }

      const settings = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        user
      )

      expect(settings.overallTheme).toBe('')
    })
  })

  describe('editor theme', function () {
    const newAccount = new Date('2026-12-01T00:00:00Z')

    async function editorTheme(ctx, ace, signUpDate = newAccount) {
      const settings = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        { ace: { darkTheme: 'overleaf_dark', ...ace }, signUpDate }
      )
      return settings.editorTheme
    }

    it('should not leave the code white with Dark when nobody chose that', async function (ctx) {
      const theme = await editorTheme(ctx, {
        overallTheme: '',
        theme: 'textmate',
      })
      expect(theme).toBe('overleaf_dark')
    })

    it('should keep the code white with Dark for somebody who chose that', async function (ctx) {
      const theme = await editorTheme(ctx, {
        overallTheme: '',
        theme: 'textmate',
        darkTheme: 'textmate',
      })
      expect(theme).toBe('textmate')
    })

    it('should keep another theme with Dark, light or dark', async function (ctx) {
      for (const theme of ['eclipse', 'monokai']) {
        expect(await editorTheme(ctx, { overallTheme: '', theme })).toBe(theme)
      }
    })

    it('should keep the default theme with Light and with System', async function (ctx) {
      for (const overallTheme of ['light-', 'system', undefined]) {
        expect(
          await editorTheme(ctx, { overallTheme, theme: 'textmate' })
        ).toBe('textmate')
      }
    })

    it('should count an old account without an overall theme as Dark', async function (ctx) {
      const theme = await editorTheme(
        ctx,
        { theme: 'textmate' },
        new Date('2022-01-01')
      )
      expect(theme).toBe('overleaf_dark')
    })

    it('should not lose the theme when no dark theme is stored', async function (ctx) {
      const theme = await editorTheme(ctx, {
        overallTheme: '',
        theme: 'textmate',
        darkTheme: undefined,
      })
      expect(theme).toBe('textmate')
    })
  })

  describe('editor settings', function () {
    const settings = ['compileOnOpen', 'lineNumbers', 'lineWrapping']

    it('should keep them on for users who never changed them', async function (ctx) {
      const user = { ace: {}, signUpDate: new Date('2022-01-01') }

      const result = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        user
      )

      for (const setting of settings) {
        expect(result[setting]).toBe(true)
      }
    })

    it('should return them when turned off', async function (ctx) {
      const user = {
        ace: { compileOnOpen: false, lineNumbers: false, lineWrapping: false },
        signUpDate: new Date('2022-01-01'),
      }

      const result = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        user
      )

      for (const setting of settings) {
        expect(result[setting]).toBe(false)
      }
    })
  })

  describe('reference provider settings', function () {
    it('should drop the _id from group entries', async function (ctx) {
      const user = {
        ace: {
          zotero: {
            enabled: true,
            disablePersonalLibrary: false,
            groups: [{ _id: 'abc123', id: '123' }],
          },
        },
        signUpDate: new Date('2022-01-01'),
      }

      const settings = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        user
      )

      expect(settings.zotero).toEqual({
        enabled: true,
        disablePersonalLibrary: false,
        groups: [{ id: '123' }],
      })
    })

    it('should leave unset providers undefined', async function (ctx) {
      const user = { ace: {}, signUpDate: new Date('2022-01-01') }

      const settings = await ctx.UserSettingsHelper.buildUserSettings(
        ctx.req,
        ctx.res,
        user
      )

      expect(settings.zotero).toBeUndefined()
    })
  })
})
