import { beforeEach, describe, expect, it, vi } from 'vitest'
import path from 'node:path'
import sinon from 'sinon'

const MODULE_PATH = path.join(
  import.meta.dirname,
  '../../../../app/src/Features/Email/EmailSender.mjs'
)

describe('EmailSender', function () {
  beforeEach(async function (ctx) {
    ctx.rateLimiter = {
      consume: sinon.stub().resolves(),
    }
    ctx.RateLimiter = {
      RateLimiter: sinon.stub().returns(ctx.rateLimiter),
    }

    ctx.Settings = {
      email: {
        transport: 'ses',
        parameters: {
          AWSAccessKeyID: 'key',
          AWSSecretKey: 'secret',
        },
        fromAddress: 'bob@bob.com',
        replyToAddress: 'sally@gmail.com',
      },
    }

    ctx.sesClient = { sendMail: sinon.stub().resolves() }

    ctx.ses = { createTransport: () => ctx.sesClient }

    ctx.SESv2Client = sinon.stub()
    ctx.SendEmailCommand = sinon.stub()

    vi.doMock('nodemailer', () => ({
      default: ctx.ses,
    }))

    vi.doMock('@aws-sdk/client-sesv2', () => ({
      SESv2Client: ctx.SESv2Client,
      SendEmailCommand: ctx.SendEmailCommand,
    }))

    vi.doMock('@overleaf/settings', () => ({
      default: ctx.Settings,
    }))

    vi.doMock(
      '../../../../app/src/infrastructure/RateLimiter',
      () => ctx.RateLimiter
    )

    ctx.EmailSender = (await import(MODULE_PATH)).default

    ctx.opts = {
      to: 'bob@bob.com',
      subject: 'new email',
      html: '<hello></hello>',
    }
  })

  describe('sendEmail', function () {
    it('should set the properties on the email to send', async function (ctx) {
      await ctx.EmailSender.promises.sendEmail(ctx.opts)
      expect(ctx.sesClient.sendMail).to.have.been.calledWithMatch({
        html: ctx.opts.html,
        to: ctx.opts.to,
        subject: ctx.opts.subject,
      })
    })

    it('should return a non-specific error', async function (ctx) {
      ctx.sesClient.sendMail.rejects(new Error('boom'))
      await expect(ctx.EmailSender.promises.sendEmail({})).to.be.rejectedWith(
        'error sending message'
      )
    })

    it('should use the from address from settings', async function (ctx) {
      await ctx.EmailSender.promises.sendEmail(ctx.opts)
      expect(ctx.sesClient.sendMail).to.have.been.calledWithMatch({
        from: ctx.Settings.email.fromAddress,
      })
    })

    it('should use the reply to address from settings', async function (ctx) {
      await ctx.EmailSender.promises.sendEmail(ctx.opts)
      expect(ctx.sesClient.sendMail).to.have.been.calledWithMatch({
        replyTo: ctx.Settings.email.replyToAddress,
      })
    })

    it('should use the reply to address in options as an override', async function (ctx) {
      ctx.opts.replyTo = 'someone@else.com'
      await ctx.EmailSender.promises.sendEmail(ctx.opts)
      expect(ctx.sesClient.sendMail).to.have.been.calledWithMatch({
        replyTo: ctx.opts.replyTo,
      })
    })

    it('leaves Reply-To unset when neither message nor global setting exists', async function (ctx) {
      delete ctx.Settings.email.replyToAddress
      await ctx.EmailSender.promises.sendEmail(ctx.opts)
      expect(ctx.sesClient.sendMail.firstCall.args[0].replyTo).to.equal(
        undefined
      )
    })

    it('preserves an invitation owner Reply-To over the configured global address', async function (ctx) {
      ctx.opts.replyTo = 'owner@iitmandi-latex.test'
      await ctx.EmailSender.promises.sendEmail(ctx.opts, 'projectInvite')
      expect(ctx.sesClient.sendMail.firstCall.args[0].replyTo).to.equal(
        'owner@iitmandi-latex.test'
      )
    })

    it('should use opts.from as override for settings fromAddress when provided', async function (ctx) {
      ctx.opts.from = 'no-reply@example.com'
      await ctx.EmailSender.promises.sendEmail(ctx.opts)
      expect(ctx.sesClient.sendMail).to.have.been.calledWithMatch({
        from: 'no-reply@example.com',
      })
    })

    it('should not send an email when the rate limiter says no', async function (ctx) {
      ctx.opts.sendingUser_id = '12321312321'
      ctx.rateLimiter.consume.rejects({ remainingPoints: 0 })
      await expect(ctx.EmailSender.promises.sendEmail(ctx.opts)).to.be.rejected
      expect(ctx.sesClient.sendMail).not.to.have.been.called
    })

    it('should send the email when the rate limtier says continue', async function (ctx) {
      ctx.opts.sendingUser_id = '12321312321'
      await ctx.EmailSender.promises.sendEmail(ctx.opts)
      expect(ctx.sesClient.sendMail).to.have.been.called
    })

    it('should not write the mail settings or SMTP password to the console', async function (ctx) {
      ctx.Settings.email.parameters.auth = {
        user: 'mailer@example.com',
        pass: 'smtp-password-never-logged',
      }
      const methods = ['log', 'info', 'warn', 'error', 'debug']
      const spies = methods.map(method =>
        vi.spyOn(console, method).mockImplementation(() => {})
      )
      let printed
      try {
        await ctx.EmailSender.promises.sendEmail(ctx.opts)
        printed = spies.flatMap(spy => spy.mock.calls)
      } finally {
        spies.forEach(spy => spy.mockRestore())
      }
      expect(ctx.sesClient.sendMail).to.have.been.called
      expect(printed).to.deep.equal([])
    })

    it('should not check the rate limiter when there is no sendingUser_id', async function (ctx) {
      ctx.EmailSender.sendEmail(ctx.opts, () => {
        expect(ctx.sesClient.sendMail).to.have.been.called
        expect(ctx.rateLimiter.consume).not.to.have.been.called
      })
    })

    describe('with plain-text email content', function () {
      beforeEach(function (ctx) {
        ctx.opts.text = 'hello there'
      })

      it('should set the text property on the email to send', async function (ctx) {
        await ctx.EmailSender.promises.sendEmail(ctx.opts)
        expect(ctx.sesClient.sendMail).to.have.been.calledWithMatch({
          html: ctx.opts.html,
          text: ctx.opts.text,
          to: ctx.opts.to,
          subject: ctx.opts.subject,
        })
      })
    })
  })

  describe('with SMTP', function () {
    it('gives up on a mail server that does not answer before the page does', async function (ctx) {
      vi.resetModules()
      const createTransport = sinon.stub().returns({})
      vi.doMock('nodemailer', () => ({ default: { createTransport } }))
      ctx.Settings.email.parameters = { host: 'mail.example', port: 587 }
      await import(MODULE_PATH)
      expect(createTransport).to.have.been.calledOnce
      const options = createTransport.firstCall.args[0]
      expect(options).to.include({ host: 'mail.example', port: 587 })
      for (const limit of [
        'dnsTimeout',
        'connectionTimeout',
        'greetingTimeout',
        'socketTimeout',
      ]) {
        expect(options[limit], limit).to.be.within(5000, 20000)
      }
    })
  })

  describe('with an SMTP login', function () {
    it('insists on encryption, unless the settings say otherwise', async function (ctx) {
      const auth = { user: 'portal', pass: 'synthetic' }
      for (const [parameters, requireTLS] of [
        [{ host: 'mail.example', auth }, true],
        [{ host: 'mail.example', auth, secure: true }, false],
        [{ host: 'mail.example', auth, ignoreTLS: true }, false],
        [{ host: 'mail.example' }, false],
      ]) {
        vi.resetModules()
        const createTransport = sinon.stub().returns({})
        vi.doMock('nodemailer', () => ({ default: { createTransport } }))
        ctx.Settings.email.parameters = parameters
        await import(MODULE_PATH)
        expect(createTransport.firstCall.args[0].requireTLS).to.equal(
          requireTLS
        )
      }
    })
  })

  describe('without a mail server', function () {
    it('logs the subject but never the body, which can hold secret links', async function (ctx) {
      vi.resetModules()
      const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn() }
      vi.doMock('@overleaf/logger', () => ({ default: logger }))
      delete ctx.Settings.email
      const EmailSender = (await import(MODULE_PATH)).default
      await EmailSender.promises.sendEmail({
        to: 'someone@example.com',
        subject: 'Project shared',
        html: '<a href="https://example.com/invite/secret-token">Join</a>',
        text: 'https://example.com/invite/secret-token',
      })
      expect(logger.info).toHaveBeenCalledOnce()
      const logged = JSON.stringify(logger.info.mock.calls)
      expect(logged).to.contain('Project shared')
      expect(logged).not.to.contain('secret-token')
      vi.doUnmock('@overleaf/logger')
    })
  })
})
