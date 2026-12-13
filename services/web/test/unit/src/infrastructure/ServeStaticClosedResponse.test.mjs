import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import express from 'express'
import fs from 'node:fs'
import os from 'node:os'
import Path from 'node:path'

const MODULE_PATH = '../../../../app/src/infrastructure/ServeStaticWrapper.mjs'

function openFileCount() {
  return fs.readdirSync('/proc/self/fd').length
}

describe('ServeStaticWrapper with a browser that has already left', function () {
  let server, base, dir
  const uncaught = []
  const onUncaught = error => uncaught.push(error)

  beforeAll(async function () {
    const { default: serveStaticWrapper } = await import(MODULE_PATH)
    dir = fs.mkdtempSync(Path.join(os.tmpdir(), 'serve-static-'))
    fs.writeFileSync(Path.join(dir, 'asset.txt'), 'x'.repeat(100000))

    const app = express()
    app.use((req, res, next) => {
      req.logger = { addFields() {}, setLevel() {} }
      // Stands in for a browser that cancels the download while the file is
      // still being looked up: the response is closed before send streams it.
      if (req.query.gone) res.destroy()
      next()
    })
    app.use(serveStaticWrapper(dir, {}))
    await new Promise(resolve => {
      server = app.listen(0, '127.0.0.1', resolve)
    })
    base = `http://127.0.0.1:${server.address().port}`
    process.on('uncaughtException', onUncaught)
  })

  afterAll(async function () {
    process.off('uncaughtException', onUncaught)
    await new Promise(resolve => server.close(resolve))
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('does not throw or leave the file open when the response is closed', async function () {
    const before = openFileCount()
    for (let i = 0; i < 20; i++) {
      await fetch(`${base}/asset.txt?gone=1`).catch(() => {})
    }
    await new Promise(resolve => setTimeout(resolve, 300))

    expect(uncaught.map(error => error.code)).to.deep.equal([])
    // Before the fix each cancelled request left one file open.
    expect(openFileCount() - before).to.be.below(5)
  })

  it('still serves whole files and ranges', async function () {
    const whole = await fetch(`${base}/asset.txt`)
    expect(whole.status).to.equal(200)
    expect((await whole.text()).length).to.equal(100000)

    const range = await fetch(`${base}/asset.txt`, {
      headers: { Range: 'bytes=0-9' },
    })
    expect(range.status).to.equal(206)
    expect(await range.text()).to.equal('xxxxxxxxxx')
  })
})
