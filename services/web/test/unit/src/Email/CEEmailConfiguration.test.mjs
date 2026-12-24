import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'

const root = path.resolve(import.meta.dirname, '../../../../../..')
const configFile = path.join(root, 'server-ce/config/settings.js')
const configSource = fs.readFileSync(configFile, 'utf8')

// Evaluate the real CE config against synthetic environment values. No ambient
// SMTP credentials, filesystem secret paths or application services are loaded.
function ceSettings(env = {}) {
  const module = { exports: {} }
  vm.runInNewContext(
    configSource,
    {
      module,
      require: createRequire(configFile),
      process: { env },
      console,
    },
    { filename: configFile }
  )
  return module.exports
}

describe('CE email configuration', function () {
  it('maps the SMTP Reply-To environment variable to the sender setting', function () {
    const settings = ceSettings({
      OVERLEAF_EMAIL_FROM_ADDRESS: 'noreply@iitmandi-latex.test',
      OVERLEAF_EMAIL_REPLY_TO: 'support@iitmandi-latex.test',
    })
    expect(settings.email.replyToAddress).to.equal(
      'support@iitmandi-latex.test'
    )
  })

  it('leaves the global Reply-To empty when none was configured', function () {
    const settings = ceSettings({
      OVERLEAF_EMAIL_FROM_ADDRESS: 'noreply@iitmandi-latex.test',
    })
    expect(settings.email.replyToAddress).to.equal('')
  })

  it('reads the SMTP password from a file without the last new line', function () {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'smtp-'))
    try {
      for (const end of ['', '\n', '\r\n']) {
        const file = path.join(dir, 'password')
        fs.writeFileSync(file, 'synthetic pass ' + end)
        const settings = ceSettings({
          OVERLEAF_EMAIL_FROM_ADDRESS: 'noreply@iitmandi-latex.test',
          OVERLEAF_EMAIL_SMTP_USER: 'noreply@iitmandi-latex.test',
          OVERLEAF_EMAIL_SMTP_PASS_FILE: file,
        })
        expect(settings.email.parameters.auth.pass).to.equal('synthetic pass ')
      }
    } finally {
      fs.rmSync(dir, { recursive: true })
    }
  })

  it('uses the institutional application name by default', function () {
    expect(ceSettings().appName).to.equal('IIT Mandi LaTeX')
  })

  it('preserves an explicit application-name override', function () {
    expect(
      ceSettings({ OVERLEAF_APP_NAME: 'Synthetic Campus Editor' }).appName
    ).to.equal('Synthetic Campus Editor')
  })

  it('ships an institutional Docker image default', function () {
    const dockerfile = fs.readFileSync(
      path.join(root, 'server-ce/Dockerfile'),
      'utf8'
    )
    const match = dockerfile.match(/^ENV OVERLEAF_APP_NAME="([^"]+)"$/m)
    expect(match?.[1]).to.equal('IIT Mandi LaTeX')
  })

  it('ships institutional branding in the root Compose example', function () {
    const compose = fs.readFileSync(
      path.join(root, 'docker-compose.yml'),
      'utf8'
    )
    const match = compose.match(/^\s+OVERLEAF_APP_NAME:\s*(.+)$/m)
    expect(match?.[1]).to.equal('IIT Mandi LaTeX')
  })
})
