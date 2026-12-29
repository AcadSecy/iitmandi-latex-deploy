import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import vm from 'node:vm'
import { expect } from 'chai'
import { v4 as uuid } from 'uuid'
import type { Meta } from '@/utils/meta'

const nodeRequire = createRequire(path.resolve(process.cwd(), 'package.json'))
const babel = nodeRequire('@babel/core') as {
  transformSync: (
    code: string,
    options: { filename: string }
  ) => { code?: string | null } | null
}

function loadHunspellManager() {
  const filename = path.resolve(
    process.cwd(),
    'frontend/js/features/source-editor/hunspell/HunspellManager.ts'
  )
  const source = fs
    .readFileSync(filename, 'utf8')
    .replace('import.meta.url', JSON.stringify('http://localhost/hunspell/'))
  const transformed = babel.transformSync(source, { filename })
  if (!transformed?.code) {
    throw new Error('Failed to transpile HunspellManager.ts')
  }
  const deps: Record<string, any> = {
    uuid: { v4: uuid },
    '@/utils/meta': {
      default: (name: keyof Meta) => window.metaAttributesCache.get(name),
      __esModule: true,
    },
    '@/utils/debugging': {
      debugConsole: { log() {}, warn() {}, error() {} },
    },
    '@/infrastructure/error-reporter': { captureException() {} },
  }
  const mod = { exports: {} as any }
  const fn = vm.runInThisContext(
    `(function(require, module, exports) { ${transformed.code} \n})`,
    { filename }
  )
  fn(
    (id: string) => {
      if (id in deps) return deps[id]
      if (id.startsWith('core-js/')) return {}
      throw new Error(`Unexpected dependency: ${id}`)
    },
    mod,
    mod.exports
  )
  return mod.exports.HunspellManager
}

describe('HunspellManager', function () {
  const OriginalWorker = globalThis.Worker
  const HunspellManager = loadHunspellManager()

  afterEach(function () {
    globalThis.Worker = OriginalWorker
  })

  function installFakeWorker() {
    const posted: any[] = []
    let terminated = false
    let listener: ((event: MessageEvent) => void) | null = null

    class FakeWorker {
      addEventListener(type: string, cb: (event: MessageEvent) => void) {
        if (type === 'message') listener = cb
      }

      postMessage(message: any) {
        posted.push(message)
      }

      terminate() {
        terminated = true
      }
    }

    globalThis.Worker = FakeWorker as unknown as typeof Worker
    window.metaAttributesCache.set('ol-baseAssetPath', '/')
    window.metaAttributesCache.set('ol-dictionariesRoot', '/dictionaries/')

    return {
      posted,
      isTerminated: () => terminated,
      emit: (data: any) => listener?.({ data } as MessageEvent),
    }
  }

  it('delivers all queued messages once the worker is listening', function () {
    const fake = installFakeWorker()
    const manager = new HunspellManager('en_US', [])
    manager.send({ type: 'spell', words: ['one'] }, () => {})
    manager.send({ type: 'spell', words: ['two'] }, () => {})

    fake.emit({ listening: true })

    expect(fake.posted.map(msg => msg.type)).to.deep.equal([
      'init',
      'spell',
      'spell',
    ])
    expect(fake.posted[1].words).to.deep.equal(['one'])
    expect(fake.posted[2].words).to.deep.equal(['two'])
    expect(manager.pendingMessages).to.have.length(0)
    manager.destroy()
  })

  it('terminates the worker immediately when destroyed before listening or after failure', function () {
    const fakeEarly = installFakeWorker()
    const early = new HunspellManager('en_US', [])
    early.send({ type: 'spell', words: ['one'] }, () => {})
    early.destroy()
    expect(fakeEarly.isTerminated()).to.equal(true)
    expect(early.callbacks.size).to.equal(0)

    const fakeFailed = installFakeWorker()
    const failed = new HunspellManager('en_US', [])
    fakeFailed.emit({ listening: true })
    fakeFailed.emit({ loadingFailed: new Error('boom') })
    expect(failed.callbacks.size).to.equal(0)
    failed.destroy()
    expect(fakeFailed.isTerminated()).to.equal(true)
    expect(failed.callbacks.size).to.equal(0)
  })

  it('clears pending callbacks on loadingFailed and delivers Hindi words with empty queue safe', function () {
    const fakeEmpty = installFakeWorker()
    const empty = new HunspellManager('hi', [])
    fakeEmpty.emit({ listening: true })
    expect(fakeEmpty.posted.map(msg => msg.type)).to.deep.equal(['init'])
    empty.destroy()

    const fakeFailed = installFakeWorker()
    const failed = new HunspellManager('hi', [])
    failed.send({ type: 'spell', words: ['हिन्दी'] }, () => {})
    expect(failed.callbacks.size).to.equal(1)
    fakeFailed.emit({ loadingFailed: new Error('wasm failed') })
    expect(failed.pendingMessages).to.have.length(0)
    expect(failed.callbacks.size).to.equal(0)
    failed.destroy()
  })
})

describe('words added to the dictionaries', function () {
  const words = (lang: string) =>
    fs
      .readFileSync(
        path.resolve(
          process.cwd(),
          `frontend/js/features/source-editor/hunspell/wordlists/${lang}.txt`
        ),
        'utf8'
      )
      .split('\n')
      .filter(Boolean)

  it('are the same in British English, but for American spellings', function () {
    const british = new Set(words('en_GB'))
    expect(words('en_US').filter(word => !british.has(word))).to.deep.equal([
      'centerline',
      'datacenter',
      'electrolyzer',
      'grayscale',
      'hemodynamic',
      'unmodeled',
    ])
  })

  it('stand once each', function () {
    for (const lang of ['en_US', 'en_GB']) {
      expect(new Set(words(lang)).size).to.equal(words(lang).length)
    }
  })
})
