// Two people type in one file while one of them loses the connection again and
// again. Every word has to be there once for both, and after a reload. With
// CHECK_DISTURB it also runs each line of it as a command on this machine while
// both are typing, such as a restart of Redis. Takes about two minutes.
// usage: CHECK_PASSWORD=... CHECK_OWNER=... CHECK_INVITED=... node connection.mjs <base> <outdir>
import { exec } from 'node:child_process'
import { promisify } from 'node:util'
import {
  check,
  invite,
  newProject,
  open,
  run,
  shot,
  step,
  text,
} from './lib.mjs'

// how many milliseconds the first person stays away in each round
const AWAY = (process.env.CHECK_AWAY ?? '900 5600 7500 2500')
  .split(' ')
  .filter(Boolean)
  .map(Number)
const DISTURB = (process.env.CHECK_DISTURB ?? '').split('\n').filter(Boolean)
const OWNER_LINE = '% AAA end of the first line'
const INVITED_LINE = '% EEE end of the second line'
const count = (all, word) => all.split(word).length - 1

// Types in front of a mark, wherever the other person's words have moved it
const put = (page, mark, words) =>
  page.evaluate(
    ([mark, words]) => {
      const { view } = document.querySelector('.cm-content').cmView
      const from = view.state.doc.toString().indexOf(mark)
      if (from < 0) throw new Error(`the line is gone: ${mark}`)
      view.dispatch({
        changes: { from, insert: words },
        userEvent: 'input.type',
      })
    },
    [mark, words]
  )

await run({ accounts: ['owner', 'invited'] }, async ({ owner, invited }) => {
  const id = await newProject(owner, 'connection')
  await invite(owner, invited, id)
  const [a, b] = [owner.page, invited.page]
  // keeps the page's connections, so that they can be cut like a real one
  await owner.context.addInitScript(() => {
    const Original = window.WebSocket
    window.checkSockets = []
    window.WebSocket = class extends Original {
      constructor(...args) {
        super(...args)
        window.checkSockets.push(this)
      }
    }
  })
  await Promise.all([open(a, id), open(b, id)])
  await put(a, '% Language setting', `${OWNER_LINE}\n${INVITED_LINE}\n`)
  // the page forbids what waitForFunction does, so ask again and again
  for (let i = 0; i < 80 && !(await text(b)).includes(INVITED_LINE); i++)
    await b.waitForTimeout(150)

  const typed = []
  const type = async (page, mark, letter, times) => {
    for (let i = 0; i < times; i++) {
      const word = `${letter}${String(typed.length + 1).padStart(3, '0')}x`
      typed.push(word)
      await put(page, mark, word + (i % 3 ? ' ' : ' हिंदी '))
      await page.waitForTimeout(40 + 30 * (i % 4))
    }
  }
  const same = async (name, detail) => {
    let first, second
    const once = all => typed.every(word => count(all, word) === 1)
    for (let i = 0; i < 160; i++) {
      ;[first, second] = await Promise.all([text(a), text(b)])
      if (first === second && once(first)) break
      await a.waitForTimeout(250)
    }
    const lost = typed.filter(w => !count(first, w) || !count(second, w))
    const twice = typed.filter(w => count(first, w) > 1 || count(second, w) > 1)
    check(
      `${name}: both have the same text, each word once`,
      first === second && !lost.length && !twice.length,
      `${typed.length} words, lost: ${lost.join(' ') || 'none'}, twice: ${twice.join(' ') || 'none'}, ${detail}`
    )
    if (first !== second || lost.length || twice.length) {
      await shot(a, `${name} first person`)
      await shot(b, `${name} second person`)
    }
  }

  for (const [who, page] of [['A', a], ['B', b]]) {
    page.on('console', m => /sync|error|denied/i.test(m.text()) && console.log('CONSOLE', who, new Date().toISOString(), m.text().slice(0, 300)))
    page.on('websocket', ws => { ws.on('framereceived', f => /otUpdateError|reconnectGracefully|forceDisconnect/.test(String(f.payload)) && console.log('FRAME', who, new Date().toISOString(), String(f.payload).slice(0, 400))) })
  }

  for (const [round, away] of AWAY.entries()) {
    await step(a, `round ${round + 1}`, async () => {
      const both = Promise.all([
        type(a, OWNER_LINE, 'p', 14),
        type(b, INVITED_LINE, 'q', 14),
      ])
      await a.waitForTimeout(350)
      await owner.context.setOffline(true)
      const cut = await a.evaluate(() => {
        const open = window.checkSockets.filter(s => s.readyState === 1)
        open.forEach(s => s.close())
        return open.length
      })
      await a.waitForTimeout(away)
      await owner.context.setOffline(false)
      await both
      await type(b, INVITED_LINE, 'q', 5)
      await same(`round ${round + 1}`, `away ${away} ms, cut ${cut}`)
    })
  }

  for (const [number, command] of DISTURB.entries()) {
    const name = `disturbance ${number + 1}`
    await step(a, name, async () => {
      const both = Promise.all([
        type(a, OWNER_LINE, 'p', 30),
        type(b, INVITED_LINE, 'q', 30),
      ])
      await a.waitForTimeout(400)
      console.log('RESTART', new Date().toISOString())
      const done = promisify(exec)(command, { timeout: 90000 })
      await Promise.all([both, done])
      await same(name, command)
    })
  }

  await step(a, 'reload', async () => {
    const before = await text(a)
    await Promise.all([open(a, id), open(b, id)])
    check(
      'a reload shows the same text to both',
      (await text(a)) === before && (await text(b)) === before,
      before.length
    )
  })
})
