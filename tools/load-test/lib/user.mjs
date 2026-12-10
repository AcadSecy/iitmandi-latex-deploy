// One simulated person: logs in, opens their own load-test project (waiting
// in the editor waiting room if every place is taken), joins the main file
// over the real-time connection, types a few characters every couple of
// seconds and compiles about once a minute, like someone writing.

import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import { Session } from './session.mjs'
import { RealtimeConnection } from './socketio.mjs'

const PHRASE =
  'The measured values agree with the model in every case we tried. ' +
  'We observe that the error falls as the mesh is refined, and the results ' +
  'show the expected order of convergence. '
const REGION_LIMIT = 400 // characters typed before the user deletes them again
const QUEUE_FIRST_POLL_MS = 500 // as the editor polls the compile queue
const QUEUE_WAITING_POLL_MS = 2000
const QUEUE_RUNNING_POLL_MS = 5000
const PLACE_CHECK_MS = 10_000 // as the waiting room asks for a place

const jitter = ms => ms * (0.8 + Math.random() * 0.4)
// fetch reports a refused or reset connection as "fetch failed": add why.
const describe = error => {
  const code = error?.cause?.code ? ` (${error.cause.code})` : ''
  return `${error?.message ?? String(error)}${code}`.slice(0, 200)
}
const decodeUtf8 = line => Buffer.from(line, 'latin1').toString('utf8')

// Logs in through the same form people use. Logins are paced by `gate`
// because the app allows each address only so many a minute.
export async function login(session, account, gate, recorder) {
  for (let attempt = 1; ; attempt++) {
    await gate.take()
    await session.page('/login')
    const { status, data } = await session.postJSON('/login', {
      email: account.login,
      password: account.password,
      _csrf: session.csrf,
    })
    if (status === 429 && attempt < 5) {
      recorder?.count('login refused: too many attempts, retried')
      await sleep(60_000)
      continue
    }
    if (status !== 200 || data?.message?.type === 'error') {
      const text =
        data?.message?.text ??
        data?.message?.key ??
        JSON.stringify(data).slice(0, 120)
      throw new Error(`login for ${account.login} answered ${status}: ${text}`)
    }
    await session.page('/project') // the session, and so the CSRF token, changed
    return
  }
}

// At most `perMinute` logins start in any 60 seconds.
export class LoginGate {
  constructor(perMinute) {
    this.perMinute = perMinute
    this.started = []
  }

  async take() {
    for (;;) {
      const now = Date.now()
      this.started = this.started.filter(at => now - at < 60_000)
      if (this.started.length < this.perMinute) {
        this.started.push(now)
        return
      }
      await sleep(this.started[0] + 60_000 - now + 50)
    }
  }
}

export class SimulatedUser {
  constructor({ account, settings, recorder, gate, stopAt, signal, log }) {
    this.account = account
    this.settings = settings
    this.recorder = recorder
    this.gate = gate
    this.stopAt = stopAt
    this.signal = signal
    this.log = log
    this.session = new Session(settings.url)
    this.editorId = randomUUID()
    this.step = 'start'
    this.phraseAt = Math.floor(Math.random() * PHRASE.length)
  }

  running() {
    return !this.signal.aborted && Date.now() < this.stopAt
  }

  editingOn(connection) {
    return this.running() && !connection.closed
  }

  // Waits, but no later than the end of the run, and not past `signal`.
  async pause(ms, signal = this.signal) {
    const wait = Math.max(0, Math.min(ms, this.stopAt - Date.now()))
    try {
      await sleep(wait, undefined, { signal })
    } catch {}
  }

  fail(error) {
    if (this.signal.aborted) return
    this.recorder.error(this.step, describe(error))
    this.log(`${this.account.login}: ${this.step} failed: ${describe(error)}`)
  }

  async run() {
    try {
      this.step = 'login'
      const started = performance.now()
      await login(this.session, this.account, this.gate, this.recorder)
      this.recorder.time('login', performance.now() - started)
      this.step = 'project'
      await this.findOrCreateProject()
    } catch (error) {
      this.fail(error)
      return
    }
    // Like the editor, come back after a lost connection or a failed
    // attempt: after about 5 s, then 10, 20, 40, and at most a minute.
    let failures = 0
    while (this.running()) {
      const outcome = await this.editingSession()
      if (outcome === 'done') return
      if (outcome === 'edited') failures = 0
      this.lostAt ??= performance.now()
      failures++
      await this.pause(
        Math.min(60_000, 5_000 * 2 ** (failures - 1)) * (0.5 + Math.random())
      )
      if (this.running()) this.recorder.count('reconnect attempts')
    }
  }

  // Open the editor, join the file and work until the run ends ('done') or
  // the connection is lost ('edited' if work got going, else 'failed').
  async editingSession() {
    let connection
    let edited = false
    const stop = new AbortController()
    try {
      this.step = 'editor page'
      if (!(await this.openEditor())) return 'done'

      this.step = 'connect'
      const started = performance.now()
      connection = await RealtimeConnection.open(this.session, this.projectId)
      this.recorder.time(
        'connect and join project',
        performance.now() - started
      )
      let endReason = 'unknown'
      connection.on('end', reason => {
        endReason = reason
        stop.abort()
        this.inflight?.failed(new Error(`connection ${reason}`))
      })
      this.listen(connection)

      this.step = 'join file'
      await this.joinDoc(connection)
      this.recorder.gauge('editing', 1)
      edited = true
      if (this.lostAt != null) {
        this.recorder.time(
          'back to editing after a lost connection',
          performance.now() - this.lostAt
        )
        this.lostAt = null
      }

      this.step = 'editing'
      const loops = await Promise.allSettled([
        this.typeLoop(connection, stop.signal),
        this.compileLoop(connection, stop.signal),
        this.keepPlaceLoop(connection, stop.signal),
      ])
      if (connection.closed && this.running()) {
        this.recorder.error('connection lost', endReason)
        return 'edited'
      }
      const failed = loops.find(loop => loop.status === 'rejected')
      if (failed && this.running()) {
        this.fail(failed.reason)
        return 'edited'
      }
      return 'done'
    } catch (error) {
      if (!this.running()) return 'done'
      this.fail(error)
      return edited ? 'edited' : 'failed'
    } finally {
      stop.abort()
      if (edited) this.recorder.gauge('editing', -1)
      if (connection && !connection.closed) connection.close()
    }
  }

  async findOrCreateProject() {
    const name = this.settings.projectName
    const response = await this.session.get('/user/projects')
    if (response.status !== 200)
      throw new Error(`project list answered ${response.status}`)
    const { projects = [] } = await response.json()
    const mine = projects.find(
      p => p.name === name && p.accessLevel === 'owner'
    )
    if (mine) {
      this.projectId = mine._id
      return
    }
    const { status, data } = await this.session.postJSON('/project/new', {
      projectName: name,
      template: 'none',
    })
    if (status !== 200 || !data?.project_id) {
      throw new Error(
        `new project answered ${status}: ${JSON.stringify(data).slice(0, 120)}`
      )
    }
    this.projectId = data.project_id
    this.recorder.count('projects created')
  }

  // The editor page; when the waiting room shows instead, ask for a place
  // every 10 seconds, as the waiting room page does. False if the run ended
  // before a place came free.
  async openEditor() {
    let started = performance.now()
    let page = await this.session.page(`/project/${this.projectId}`)
    if (page.status !== 200)
      throw new Error(`editor page answered ${page.status}`)
    if (page.html.includes('editor-waiting-room-root')) {
      const position = Number(
        page.html.match(/data-position="(\d+)"/)?.[1] ?? 0
      )
      this.recorder.count('sent to the waiting room')
      this.recorder.position(position)
      this.recorder.gauge('waiting', 1)
      const waitStarted = performance.now()
      let admitted = false
      try {
        while (
          this.running() &&
          performance.now() - waitStarted < this.settings.waitTimeoutMs
        ) {
          await this.pause(this.settings.placeCheckMs ?? PLACE_CHECK_MS)
          const { status, data } = await this.session.postJSON(
            '/editor-places/check'
          )
          if (status !== 200) throw new Error(`place check answered ${status}`)
          if (data.admitted) {
            admitted = true
            break
          }
          this.recorder.position(data.position ?? 0)
        }
      } finally {
        this.recorder.gauge('waiting', -1)
      }
      if (!admitted) {
        this.recorder.count(
          this.running()
            ? 'gave up in the waiting room'
            : 'still waiting when the run ended'
        )
        return false
      }
      this.recorder.time('waiting room', performance.now() - waitStarted)
      started = performance.now()
      page = await this.session.page(`/project/${this.projectId}`)
      if (page.html.includes('editor-waiting-room-root')) {
        throw new Error(
          'admitted, but the editor page showed the waiting room again'
        )
      }
    }
    this.recorder.time('editor page', performance.now() - started)

    // The editor renews its place while the person is active.
    const { status, data } = await this.session.postJSON('/editor-places/check')
    if (status === 200 && data?.enabled)
      this.placeHeartbeatMs = (data.heartbeatSeconds ?? 60) * 1000
    return true
  }

  listen(connection) {
    connection.on('otUpdateApplied', update => {
      if (update?.doc !== this.docId) return
      if (!update.op && this.inflight && update.v === this.inflight.v)
        this.inflight.applied()
      else if (update.op)
        this.recorder.count('edits from another client (not expected)')
    })
    connection.on('otUpdateError', error => {
      this.recorder.error('edit rejected', describe(error?.message ?? error))
      this.inflight?.failed(new Error('otUpdateError'))
    })
    connection.on('reconnectGracefully', () =>
      this.recorder.count('asked to reconnect (server restarting)')
    )
    connection.on('forceDisconnect', () =>
      this.recorder.count('disconnected by the server')
    )
  }

  async joinDoc(connection) {
    const project = connection.project
    this.docId = project.rootDoc_id ?? project.rootFolder?.[0]?.docs?.[0]?._id
    if (!this.docId) throw new Error('the project has no file to edit')
    const started = performance.now()
    const [error, lines, version] = await connection.call('joinDoc', [
      this.docId,
      { encodeRanges: true },
    ])
    if (error)
      throw new Error(`joinDoc: ${error.message ?? JSON.stringify(error)}`)
    this.recorder.time('open file', performance.now() - started)
    this.text = lines.map(decodeUtf8).join('\n')
    this.version = version
    // Type just before \end{document}, so the project keeps compiling.
    const end = this.text.lastIndexOf('\\end{document}')
    this.regionStart = end === -1 ? this.text.length : end
    this.region = ''
  }

  nextChars() {
    let out = ''
    while (out.length < this.settings.charsPerEdit) {
      out += PHRASE[this.phraseAt]
      this.phraseAt = (this.phraseAt + 1) % PHRASE.length
    }
    return out
  }

  async typeLoop(connection, signal) {
    while (this.editingOn(connection)) {
      await this.pause(jitter(this.settings.editEveryMs), signal)
      if (!this.editingOn(connection)) break
      const op =
        this.region.length >= REGION_LIMIT
          ? { p: this.regionStart, d: this.region }
          : { p: this.regionStart + this.region.length, i: this.nextChars() }
      await this.sendEdit(connection, op)
    }
  }

  // One edit at a time, as the editor sends them: wait until the server has
  // applied it (otUpdateApplied) before the next.
  async sendEdit(connection, op) {
    const v = this.version
    const started = performance.now()
    const applied = new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error(`edit v${v} not applied in 30 s`)),
        30_000
      )
      this.inflight = {
        v,
        applied: () => (clearTimeout(timer), resolve()),
        failed: error => (clearTimeout(timer), reject(error)),
      }
    })
    applied.catch(() => {})
    const [error] = await connection.call('applyOtUpdate', [
      this.docId,
      { doc: this.docId, op: [op], v },
    ])
    if (error)
      throw new Error(
        `applyOtUpdate: ${error.message ?? JSON.stringify(error)}`
      )
    this.recorder.time('edit accepted', performance.now() - started)
    await applied
    this.inflight = null
    this.recorder.edit(performance.now() - started)
    this.version = v + 1
    if (op.i) this.region += op.i
    else this.region = ''
  }

  async compileLoop(connection, signal) {
    await this.pause(
      Math.random() * this.settings.compileEverySeconds * 1000,
      signal
    )
    while (this.editingOn(connection)) {
      await this.compile()
      await this.pause(jitter(this.settings.compileEverySeconds * 1000), signal)
    }
  }

  async compile() {
    this.recorder.gauge('compiling', 1)
    const started = performance.now()
    const queue = this.watchQueue(started)
    try {
      const { status, data } = await this.session.postJSON(
        `/project/${this.projectId}/compile?auto_compile=false&enable_pdf_caching=false`,
        {
          rootDoc_id: this.docId,
          draft: false,
          check: 'silent',
          incrementalCompilesEnabled: true,
          stopOnFirstError: false,
          editorId: this.editorId,
        },
        {
          timeoutMs: Math.max(
            30_000,
            Math.min(10 * 60_000, this.stopAt + 120_000 - Date.now())
          ),
        }
      )
      const elapsed = performance.now() - started
      if (status !== 200) {
        this.recorder.compile(`answered ${status}`, elapsed)
        this.recorder.error(
          'compile request',
          `${status}: ${JSON.stringify(data).slice(0, 120)}`
        )
        return
      }
      this.recorder.compile(data.status, elapsed)
      if (data.timings?.compileE2E)
        this.recorder.time('compile, server side', data.timings.compileE2E)
      if (data.status === 'success' && this.settings.fetchPdf)
        await this.fetchPdf(data)
    } catch (error) {
      this.recorder.compile('no answer', performance.now() - started)
      this.recorder.error('compile request', describe(error))
    } finally {
      queue.stop()
      this.recorder.gauge('compiling', -1)
    }
  }

  // Polls the compile queue as the editor does while a compile is out, and
  // records how long this compile waited for a slot.
  watchQueue(started) {
    let stopped = false
    let waited = false
    const poll = async () => {
      if (stopped || this.queueMissing) return
      try {
        const response = await this.session.get(
          `/project/${this.projectId}/compile/queue`,
          { timeoutMs: 10_000 }
        )
        if (response.status === 404) {
          this.queueMissing = true // a server without the compile queue
          return
        }
        const status = await response.json()
        if (stopped) return
        if (status.state === 'waiting') {
          if (!waited) this.recorder.count('compiles that queued')
          waited = true
          this.recorder.peak('compileQueueLength', status.waiting)
          setTimeout(poll, QUEUE_WAITING_POLL_MS)
          return
        }
        if (waited && status.state === 'running') {
          this.recorder.time('compile queue wait', performance.now() - started)
          waited = false
        }
        if (status.state === 'running') setTimeout(poll, QUEUE_RUNNING_POLL_MS)
      } catch {}
    }
    setTimeout(poll, QUEUE_FIRST_POLL_MS)
    return {
      stop: () => {
        stopped = true
      },
    }
  }

  async fetchPdf(compileResponse) {
    const pdf = compileResponse.outputFiles?.find(
      file => file.path === 'output.pdf'
    )
    if (!pdf?.url) return
    const query = new URLSearchParams()
    if (compileResponse.compileGroup)
      query.set('compileGroup', compileResponse.compileGroup)
    if (compileResponse.clsiServerId)
      query.set('clsiserverid', compileResponse.clsiServerId)
    const started = performance.now()
    const response = await this.session.get(`${pdf.url}?${query}`, {
      timeoutMs: 60_000,
    })
    const bytes = (await response.arrayBuffer()).byteLength
    if (response.status !== 200) {
      this.recorder.error('PDF download', `answered ${response.status}`)
      return
    }
    this.recorder.time('PDF download', performance.now() - started)
    this.recorder.count('PDF bytes downloaded', bytes)
  }

  async keepPlaceLoop(connection, signal) {
    if (!this.placeHeartbeatMs) return
    while (this.editingOn(connection)) {
      await this.pause(this.placeHeartbeatMs, signal)
      if (!this.editingOn(connection)) break
      const { status, data } = await this.session.postJSON(
        '/editor-places/check'
      )
      if (status !== 200 || !data?.admitted)
        this.recorder.count('editor place lost while editing')
    }
  }
}
