import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as path from 'node:path'
import sinon from 'sinon'
import MockRequest from '../../../../../test/unit/src/helpers/MockRequest.mjs'
import MockResponse from '../../../../../test/unit/src/helpers/MockResponse.mjs'

const modulePath = path.join(
  import.meta.dirname,
  '../../../app/src/ReportProblemController.mjs'
)
const sourceCodePath = path.join(
  import.meta.dirname,
  '../../../../source-code/app/src/SourceCode.mjs'
)

const APP = path.join(import.meta.dirname, '../../../../../app/src')
const SMTP = { parameters: { host: 'smtp.example.com' } }

describe('ReportProblemController', function () {
  beforeEach(async function (ctx) {
    vi.resetModules()
    ctx.getArchive = vi.fn().mockResolvedValue({
      revision: '0123456789abcdef0123456789abcdef01234567',
    })
    ctx.Settings = {
      adminEmail: 'admin@example.com',
      appName: 'IIT Mandi LaTeX',
      siteUrl: 'https://latex.example.com/',
    }
    vi.doMock('@overleaf/settings', () => ({ default: ctx.Settings }))
    vi.doMock(sourceCodePath, () => ({
      default: { getArchive: ctx.getArchive },
    }))
    ctx.EmailHandler = { promises: { sendEmail: sinon.stub().resolves() } }
    vi.doMock(path.join(APP, 'Features/Email/EmailHandler.mjs'), () => ({
      default: ctx.EmailHandler,
    }))
    ctx.Controller = (await import(modulePath)).default
    ctx.req = new MockRequest(vi)
    ctx.req.headers['user-agent'] = 'Mozilla/5.0 (X11; Linux) Firefox/130'
    ctx.res = new MockResponse(vi)
    ctx.preview = async () => {
      await ctx.Controller.showReport(ctx.req, ctx.res)
      return ctx.res.renderedVariables
    }
    ctx.send = async () => {
      await ctx.Controller.sendReport(ctx.req, ctx.res)
      return new URL(ctx.res.redirectedTo)
    }
  })

  describe('showReport', function () {
    it('shows the details the email will hold', async function (ctx) {
      ctx.req.query.page = '/project/abc123'
      const { page, details } = await ctx.preview()

      expect(ctx.res.renderedTemplate).toMatch(/views\/report-problem$/)
      expect(page).toBe('/project/abc123')
      expect(ctx.res.renderedVariables.email).toBe('admin@example.com')
      expect(ctx.res.headers['Cache-Control']).toBe('no-store')
      expect(details).toEqual({
        page: 'https://latex.example.com/project/abc123',
        version: '0123456789ab',
        browser: 'Mozilla/5.0 (X11; Linux) Firefox/130',
      })
    })

    it('takes the page from the referrer, without its query string', async function (ctx) {
      ctx.req.headers.referer = 'https://latex.example.com/login?token=x#y'
      const { page } = await ctx.preview()

      expect(page).toBe('/login')
    })

    it('ignores a referrer on another site', async function (ctx) {
      for (const referer of [
        'https://evil.example.com/project/abc123',
        'http://latex.example.com/project/abc123',
        'https://latex.example.com:8443/project/abc123',
      ]) {
        ctx.req.headers.referer = referer
        const { page, details } = await ctx.preview()
        expect(page).toBe('')
        expect(details.page).toBe('')
      }
    })

    it('ignores pages on other sites', async function (ctx) {
      for (const page of [
        '//evil.example.com/x',
        '/\\evil.example.com/x',
        'https://evil.example.com',
      ]) {
        ctx.req.query.page = page
        expect((await ctx.preview()).page).toBe('')
      }
    })

    it('drops secret share and invite token paths from query and referrer', async function (ctx) {
      const secretPaths = [
        '/read/abcdefghijkl',
        '/read/abcdefghijkl/grant',
        '/READ/ABCDEFGHIJKL',
        '/%72ead/abcdefghijkl',
        '/read//abcdefghijkl',
        '/123456abcdef',
        '/123456abcdef/grant',
        '/%3123456abcdef',
        '/project/60867f47174dfd13f1e00000/invite/token/secretvalue',
        '/project/60867f47174dfd13f1e00000/invite/token/secretvalue/accept',
        '/project/60867f47174dfd13f1e00000/invite/%74oken/secretvalue',
        '/subscription/invites/secretteamtoken',
        '/foo/../read/abcdefghijkl',
        '/./123456abcdef',
        '/project/abc/x/../../../read/abcdefghijkl',
        '/read/abcdefghijkl%zz',
      ]
      for (const secretPath of secretPaths) {
        ctx.req.query.page = secretPath
        delete ctx.req.headers.referer
        const fromQuery = await ctx.preview()
        expect(fromQuery.page, secretPath).toBe('')
        expect(fromQuery.details.page, secretPath).toBe('')

        delete ctx.req.query.page
        ctx.req.headers.referer = `https://latex.example.com${secretPath}`
        const fromReferer = await ctx.preview()
        expect(fromReferer.page, secretPath).toBe('')
        expect(fromReferer.details.page, secretPath).toBe('')
      }
    })

    it('removes control characters and limits lengths', async function (ctx) {
      ctx.req.query.page = '/project/a\tb\u0000c\u2028d' + 'x'.repeat(500)
      ctx.req.headers['user-agent'] =
        'Firefox\r\nbcc: a@example.com\t\u0085\u2029' + 'y'.repeat(500)
      const { page, details } = await ctx.preview()

      expect(page).toMatch(/^\/project\/a b c dx+$/)
      expect(page).toHaveLength(200)
      expect(details.browser).toMatch(/^Firefox bcc: a@example.com y+$/)
      expect(details.browser).toHaveLength(300)
    })

    it('still works when the version cannot be read', async function (ctx) {
      ctx.getArchive.mockRejectedValue(new Error('EACCES'))
      ctx.req.headers.referer = 'not a url'
      delete ctx.req.headers['user-agent']
      const { page, details } = await ctx.preview()

      expect(page).toBe('')
      expect(details).toEqual({
        page: '',
        version: 'unknown',
        browser: 'unknown',
      })
    })
  })

  describe('which form is shown', function () {
    it('opens an email app when the platform cannot send mail', async function (ctx) {
      expect((await ctx.preview()).sendsMail).toBe(false)
    })

    it('sends from the page when it can, with the browser in full', async function (ctx) {
      ctx.Settings.email = SMTP
      ctx.req.headers['user-agent'] = 'é'.repeat(300)
      ctx.req.session = { user: { _id: 'user-1', email: 'asha@example.com' } }
      const { sendsMail, reporter, details } = await ctx.preview()
      expect(sendsMail).toBe(true)
      expect(reporter).toBe('asha@example.com')
      expect(details.browser).toBe('é'.repeat(300))
    })

    it('does not offer to send without a support address', async function (ctx) {
      ctx.Settings.email = SMTP
      ctx.Settings.adminEmail = 'placeholder@example.com'
      expect((await ctx.preview()).sendsMail).toBe(false)
    })

    it('does not offer to send when email parameters have no transport', async function (ctx) {
      for (const email of [
        {
          fromAddress: 'noreply@example.com',
          parameters: {
            AWSAccessKeyID: undefined,
            AWSSecretKey: undefined,
            region: 'us-east-1',
            host: undefined,
            port: undefined,
          },
        },
        { fromAddress: 'noreply@example.com', parameters: { host: '   ' } },
        {
          fromAddress: 'noreply@example.com',
          parameters: { AWSAccessKeyID: 'key-only' },
        },
        { fromAddress: 'noreply@example.com', parameters: {} },
        {
          fromAddress: 'noreply@example.com',
          parameters: { service: 'gmail' },
        },
        {
          fromAddress: 'noreply@example.com',
          parameters: { url: 'smtp://smtp.example.com' },
        },
        { fromAddress: 'noreply@example.com', parameters: { sendmail: true } },
        {
          fromAddress: 'noreply@example.com',
          driver: 'ses',
          parameters: { host: 'smtp.example.com' },
        },
        {
          fromAddress: 'noreply@example.com',
          driver: 'ses',
          parameters: { AWSAccessKeyID: '   ', AWSSecretKey: 'secret' },
        },
      ]) {
        ctx.Settings.email = email
        expect((await ctx.preview()).sendsMail).toBe(false)
      }
      ctx.Settings.email = {
        fromAddress: 'noreply@example.com',
        driver: 'ses',
        parameters: { AWSAccessKeyID: 'key', AWSSecretKey: 'secret' },
      }
      expect((await ctx.preview()).sendsMail).toBe(true)
    })
  })

  describe('submitReport', function () {
    beforeEach(function (ctx) {
      ctx.Settings.email = SMTP
      ctx.sendEmail = ctx.EmailHandler.promises.sendEmail
      ctx.submit = async body => {
        ctx.req.body = {
          message: 'It broke',
          email: 'ravi@example.com',
          ...body,
        }
        await ctx.Controller.submitReport(ctx.req, ctx.res)
        return JSON.parse(ctx.res.body)
      }
      ctx.expectRefused = (answer, status) => {
        expect(ctx.res.statusCode).toBe(status)
        expect(answer.message.type).toBe('error')
        expect(answer.message.text).toBeTruthy()
        sinon.assert.notCalled(ctx.sendEmail)
      }
    })

    it('mails the message to the support address', async function (ctx) {
      const answer = await ctx.submit({
        message: '  It broke\r\nafter I pressed Recompile ',
        page: '/project/abc123?token=x',
        include_page: '1',
      })
      expect(answer).toEqual({})
      sinon.assert.calledOnceWithExactly(ctx.sendEmail, 'problemReport', {
        to: 'admin@example.com',
        replyTo: 'ravi@example.com',
        reporter: 'ravi@example.com',
        loggedIn: false,
        message: 'It broke\nafter I pressed Recompile',
        details: {
          page: 'https://latex.example.com/project/abc123',
          version: '0123456789ab',
          browser: 'Mozilla/5.0 (X11; Linux) Firefox/130',
        },
      })
    })

    it('uses the account of someone who is logged in, not the form', async function (ctx) {
      ctx.req.session = { user: { _id: 'user-1', email: 'asha@example.com' } }
      await ctx.submit({ email: 'someone-else@example.com' })
      sinon.assert.calledWithMatch(ctx.sendEmail, 'problemReport', {
        replyTo: 'asha@example.com',
        reporter: 'asha@example.com',
        loggedIn: true,
      })
    })

    it('leaves the page out when the student unticks it', async function (ctx) {
      await ctx.submit({ page: '/project/abc123' })
      expect(ctx.sendEmail.firstCall.args[1].details.page).toBe('')
    })

    for (const email of [
      undefined,
      '',
      'not-an-email',
      'a@example.com, b@example.com',
      'a@example.com\r\nBcc: b@example.com',
    ]) {
      it(`refuses the reply address ${JSON.stringify(email)}`, async function (ctx) {
        ctx.expectRefused(await ctx.submit({ email }), 422)
      })
    }

    it('refuses an empty or very long message', async function (ctx) {
      ctx.expectRefused(await ctx.submit({ message: ' \n ' }), 422)
      ctx.expectRefused(await ctx.submit({ message: 'x'.repeat(5001) }), 422)
    })

    it('says so when the mail did not go out, and where to write', async function (ctx) {
      ctx.sendEmail.rejects(new Error('error sending message'))
      const answer = await ctx.submit()
      expect(ctx.res.statusCode).toBe(500)
      expect(answer.message.text).toContain('could not be sent')
      expect(answer.message.text).toContain('admin@example.com')
    })

    it('never claims to send without mail settings', async function (ctx) {
      delete ctx.Settings.email
      const answer = await ctx.submit()
      ctx.expectRefused(answer, 503)
      expect(answer.message.text).toContain('admin@example.com')
    })

    it('explains a missing reply address when the form omitted the email box', async function (ctx) {
      const answer = await ctx.submit({ email: undefined })
      ctx.expectRefused(answer, 422)
      expect(answer.message.text).toContain('reload the page')
      expect(answer.message.text).toContain('admin@example.com')
    })

    it('drops secret share and invite token paths even on submit', async function (ctx) {
      await ctx.submit({
        page: '/project/60867f47174dfd13f1e00000/invite/token/secretvalue',
        include_page: '1',
      })
      expect(ctx.sendEmail.firstCall.args[1].details.page).toBe('')
    })

    it('renders a confirmation page for a plain HTML form post', async function (ctx) {
      ctx.req.accepts = types => types.find(type => ['html'].includes(type))
      ctx.req.body = {
        message: 'It broke',
        email: 'ravi@example.com',
      }
      await ctx.Controller.submitReport(ctx.req, ctx.res)
      expect(ctx.res.statusCode).toBe(200)
      expect(ctx.res.renderedTemplate).toMatch(/views\/report-problem$/)
      expect(ctx.res.renderedVariables.sent).toBe(true)
      expect(ctx.res.headers['Cache-Control']).toBe('no-store')
      sinon.assert.calledOnce(ctx.sendEmail)
    })

    it('re-renders the form with the typed message when a plain HTML post fails', async function (ctx) {
      ctx.sendEmail.rejects(new Error('smtp down'))
      ctx.req.accepts = types => types.find(type => ['html'].includes(type))
      ctx.req.body = {
        message: 'मेरी रिपोर्ट',
        email: 'ravi@example.com',
        page: '/project/abc123',
        include_page: '1',
      }
      await ctx.Controller.submitReport(ctx.req, ctx.res)
      expect(ctx.res.statusCode).toBe(500)
      expect(ctx.res.renderedTemplate).toMatch(/views\/report-problem$/)
      expect(ctx.res.renderedVariables.sent).toBe(false)
      expect(ctx.res.renderedVariables.errorMessage).toContain(
        'admin@example.com'
      )
      expect(ctx.res.renderedVariables.draft).toEqual({
        message: 'मेरी रिपोर्ट',
        email: 'ravi@example.com',
        includePage: true,
      })
      expect(ctx.res.headers['Cache-Control']).toBe('no-store')
    })
  })

  describe('sendReport', function () {
    for (const address of [
      undefined,
      '',
      'not-an-email',
      'placeholder@example.com',
      'a@example.com,b@example.com',
      'a@example.com?bcc=b@example.com',
      'a@example.com\r\nBcc: b@example.com',
    ]) {
      it(`does not open a composer with an unavailable support address (${JSON.stringify(address)})`, async function (ctx) {
        ctx.Settings.adminEmail = address
        ctx.req.query = { page: '/project/abc123', include_page: '1' }
        expect((await ctx.preview()).email).toBeNull()
        await ctx.Controller.sendReport(ctx.req, ctx.res)
        expect(ctx.res.statusCode).toBe(503)
        expect(ctx.res.redirected).toBe(false)
        expect(ctx.res.renderedVariables.email).toBeNull()
        expect(ctx.res.headers['Cache-Control']).toBe('no-store')
      })
    }

    it('encodes URI delimiters in a valid mailbox without adding recipients or headers', async function (ctx) {
      ctx.Settings.adminEmail = 'help?desk+latex@example.com'
      const url = await ctx.send()
      expect(decodeURIComponent(url.pathname)).toBe(
        'help?desk+latex@example.com'
      )
      expect([...url.searchParams.keys()]).toEqual(['subject', 'body'])
    })

    it('opens an email to the admin address with the details filled in', async function (ctx) {
      ctx.req.query = { page: '/project/abc123', include_page: '1' }
      const url = await ctx.send()

      expect(url.protocol + url.pathname).toBe('mailto:admin@example.com')
      expect(url.searchParams.get('subject')).toBe(
        'IIT Mandi LaTeX: problem report'
      )
      const body = url.searchParams.get('body')
      expect(body).toContain(
        'page: https://latex.example.com/project/abc123\r\n'
      )
      expect(body).toContain('version: 0123456789ab\r\n')
      expect(body).toContain('browser: Mozilla/5.0 (X11; Linux) Firefox/130')
      // mail clients show a "+" as it is
      expect(ctx.res.redirectedTo).not.toContain('+')
    })

    it('puts the message typed on the page into the email', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.body = {
        message: 'PDF is blank & stuck\r\nसूची\tगायब',
        page: '/project/abc123',
        include_page: '1',
      }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).toMatch(/^PDF is blank & stuck\r\nसूची गायब\r\n/)
      expect(body).not.toContain('What went wrong')
      expect(body).toContain('page: https://latex.example.com/project/abc123')
    })

    it('cuts a message that would make the link too long', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.body = { message: 'क'.repeat(1000) }
      const body = (await ctx.send()).searchParams.get('body')

      expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
      expect(body).toMatch(/^क{50,}\.\.\.\r\n/)
      expect(body).toContain('version: 0123456789ab')
    })

    it('cuts Hindi text between grapheme clusters, not inside a vowel sign', async function (ctx) {
      ctx.req.method = 'POST'
      for (const prefix of ['', 'अ', 'अआ']) {
        ctx.req.body = { message: prefix + 'कि'.repeat(500) }
        const body = (await ctx.send()).searchParams.get('body')
        expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
        expect(body).toMatch(new RegExp(`^${prefix}(?:कि)+\\.\\.\\.\\r\\n`))
      }
    })

    it('sheds browser and page before dropping a user message', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.headers['user-agent'] = 'Mozilla/5.0 ' + 'x'.repeat(250)
      ctx.req.body = {
        message: 'क'.repeat(100),
        page: '/' + 'é'.repeat(199),
        include_page: '1',
      }
      const body = (await ctx.send()).searchParams.get('body')

      expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
      expect(body).toContain('क'.repeat(100))
      expect(body).not.toContain('What went wrong')
    })

    it('keeps a normal page link and browser when a long Hindi paste still must be cut', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.body = {
        message: 'क'.repeat(1000),
        page: '/project/60867f47174dfd13f1e00000',
        include_page: '1',
      }
      const body = (await ctx.send()).searchParams.get('body')

      expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
      expect(body).toMatch(/^क{40,}\.\.\.\r\n/)
      expect(body).toContain(
        'page: https://latex.example.com/project/60867f47174dfd13f1e00000'
      )
      expect(body).toContain('browser: Mozilla/5.0 (X11; Linux) Firefox/130')
    })

    it('handles Hindi conjuncts, ZWJ emoji, lone surrogates, shell syntax and fuzz inputs safely', async function (ctx) {
      ctx.req.method = 'POST'
      const samples = [
        'क्ष ज्ञ प्र स्त्री हिन्दी मैं हूँ '.repeat(40),
        '👨‍👩‍👧‍👦'.repeat(200),
        'a\uD83Db\uDC00c'.repeat(50),
        '$(id) ${HOME}; rm -rf / & + = ? # %',
        '\r\n\r\n   \t\u0000\u2028\u2029   ',
        'आ'.repeat(100000),
      ]
      for (const message of samples) {
        ctx.req.body = {
          message,
          page: '/project/60867f47174dfd13f1e00000',
          include_page: '1',
        }
        const url = await ctx.send()
        expect(url.protocol + url.pathname).toBe('mailto:admin@example.com')
        expect([...url.searchParams.keys()]).toEqual(['subject', 'body'])
        expect(ctx.res.redirectedTo).not.toContain('+')
        expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
        expect(url.searchParams.get('body')).not.toMatch(/[^\r]\n/)
      }
      // Deterministic pseudo-random combinations of scripts, delimiters and lengths
      let seed = 42
      const nextInt = max => {
        seed = (seed * 1664525 + 1013904223) >>> 0
        return seed % max
      }
      const alphabet = [
        'a',
        ' ',
        '\n',
        '+',
        '&',
        '%',
        'क',
        'ि',
        '्',
        'र',
        '😀',
        '\t',
      ]
      for (let i = 0; i < 60; i++) {
        const len = nextInt(1200)
        let message = ''
        for (let j = 0; j < len; j++) {
          message += alphabet[nextInt(alphabet.length)]
        }
        ctx.req.body = {
          message,
          page: nextInt(2) ? '/' + 'é'.repeat(nextInt(199)) : '/project/abc',
          include_page: nextInt(2) ? '1' : undefined,
        }
        ctx.req.headers['user-agent'] = 'UA-' + 'x'.repeat(nextInt(300))
        const url = await ctx.send()
        expect(url.protocol).toBe('mailto:')
        expect([...url.searchParams.keys()]).toEqual(['subject', 'body'])
        expect(ctx.res.redirectedTo).not.toContain('+')
        expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
        expect(url.searchParams.get('body')).not.toMatch(/[^\r]\n/)
      }
    })

    it('never replaces a message with the placeholder when nothing fits', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.Settings.appName = 'A'.repeat(1850)
      ctx.req.body = { message: 'मेरा बग' }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).not.toContain('What went wrong')
      expect(body).toMatch(/^\.\.\.\r\n/)
    })

    it('leaves out a page link that is too long, and keeps the message', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.body = {
        message: 'PDF is blank',
        page: '/' + 'क'.repeat(199),
        include_page: '1',
      }
      const body = (await ctx.send()).searchParams.get('body')

      expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
      expect(body).toMatch(/^PDF is blank\r\n/)
      expect(body).not.toContain('page:')
    })

    it('does not take a message from the address', async function (ctx) {
      ctx.req.query = { message: 'typed text' }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).not.toContain('typed text')
    })

    it('ignores a message that is not text', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.body = { message: ['a', 'b'] }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).toMatch(/^What went wrong/)
    })

    it('handles a POST request with no parsed body', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.body = undefined
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).toMatch(/^What went wrong/)
      expect(body).not.toContain('page:')
    })

    it('does not split a surrogate pair when trimming a long message', async function (ctx) {
      ctx.req.method = 'POST'
      ctx.req.body = { message: 'a'.repeat(999) + '😀' }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).toMatch(/^a{999}😀\r\n/)
      expect(body).not.toContain('\uFFFD')

      ctx.req.body = { message: '😀'.repeat(1001) }
      const emojiBody = (await ctx.send()).searchParams.get('body')

      expect(emojiBody).not.toContain('\uFFFD')
      expect(emojiBody).toMatch(/^😀{50,}\.\.\.\r\n/u)
    })

    it('leaves the page out when the student unticks it', async function (ctx) {
      ctx.req.query = { page: '/project/abc123' }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).not.toContain('page:')
      expect(body).not.toContain('abc123')
      expect(body).toContain('version: 0123456789ab\r\n')
    })

    it('ignores pages on other sites', async function (ctx) {
      ctx.req.query = { page: '//evil.example.com/x', include_page: '1' }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).not.toContain('page:')
    })

    it('ends every line of the message with CRLF', async function (ctx) {
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).not.toMatch(/[^\r]\n/)
    })

    it('shows the preview the same browser the long email will hold', async function (ctx) {
      ctx.req.headers['user-agent'] = 'é'.repeat(300)
      ctx.req.query = { page: '/' + 'é'.repeat(150), include_page: '1' }
      const { details } = await ctx.preview()
      const body = (await ctx.send()).searchParams.get('body')

      expect(details.browser).toBe('unknown')
      expect(ctx.res.redirectedTo.length).toBeLessThanOrEqual(1900)
      expect(body).toContain('browser: unknown')
      expect(body).toContain('page: https://')
    })

    it('keeps the long browser out of the email when the page is unticked', async function (ctx) {
      ctx.req.headers['user-agent'] = 'é'.repeat(300)
      ctx.req.query = { page: '/' + 'é'.repeat(150) }
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).toContain('browser: unknown')
      expect(body).not.toContain('page:')
    })

    it('keeps a hostile User-Agent on one line', async function (ctx) {
      ctx.req.headers['user-agent'] = 'Firefox\r\nbcc: someone@example.com'
      const body = (await ctx.send()).searchParams.get('body')

      expect(body).not.toMatch(/\nbcc:/)
    })
  })
})
