import { expect } from 'chai'
import Module from 'node:module'

type PostedMessage = Record<string, any>
type Listener = (event: { data: any }) => unknown

type ModuleLoad = (request: string, parent: unknown, isMain: boolean) => unknown

describe('pyodide.worker', function () {
  let originalSelf: unknown
  let hasOwnSelf: boolean
  let originalLoad: ModuleLoad
  let listeners: Listener[]
  let messages: PostedMessage[]

  async function waitForMessage(type: string, timeoutMs = 2000) {
    const deadline = Date.now() + timeoutMs
    while (true) {
      const found = messages.find(message => message.type === type)
      if (found) {
        return found
      }
      if (Date.now() > deadline) {
        throw new Error(
          `Timed out waiting for worker message '${type}'; got: ${JSON.stringify(messages)}`
        )
      }
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  }

  before(function () {
    const fakePyodide = {
      version: '0.0.0',
      loadPyodide: async () => {
        throw new Error('wasm missing')
      },
    }
    const moduleApi = Module as unknown as { _load: ModuleLoad }
    originalLoad = moduleApi._load
    moduleApi._load = function (request, parent, isMain) {
      if (
        request === 'https://assets.example.test/js/libs/pyodide/pyodide.mjs'
      ) {
        return fakePyodide
      }
      return originalLoad.call(this, request, parent, isMain)
    }

    hasOwnSelf = Object.prototype.hasOwnProperty.call(globalThis, 'self')
    originalSelf = (globalThis as { self?: unknown }).self
    listeners = []
    messages = []
    Object.defineProperty(globalThis, 'self', {
      configurable: true,
      writable: true,
      value: {
        addEventListener: (type: string, listener: Listener) => {
          if (type === 'message') {
            listeners.push(listener)
          }
        },
        postMessage: (message: PostedMessage) => {
          messages.push(message)
        },
      },
    })
    require('../../../frontend/js/components/editor/python/pyodide.worker')
  })

  after(function () {
    const moduleApi = Module as unknown as { _load: ModuleLoad }
    moduleApi._load = originalLoad
    if (hasOwnSelf) {
      Object.defineProperty(globalThis, 'self', {
        configurable: true,
        writable: true,
        value: originalSelf,
      })
    } else {
      delete (globalThis as { self?: unknown }).self
    }
  })

  it('posts a failed run-code-result when loadPyodide fails', async function () {
    for (const listener of listeners) {
      await listener({
        data: { type: 'init', baseAssetPath: 'https://assets.example.test/' },
      })
    }
    await waitForMessage('loaded')

    let rejected: unknown = null
    for (const listener of listeners) {
      try {
        await listener({
          data: {
            type: 'run-code',
            fileId: 'main.py',
            executionId: 'exec-1',
            code: 'print("hello")',
            files: [],
          },
        })
      } catch (err) {
        rejected = err
      }
    }

    expect(rejected).to.equal(null)
    const result = await waitForMessage('run-code-result')
    expect(result.success).to.equal(false)
    expect(result.executionId).to.equal('exec-1')
    expect(
      messages.some(
        message =>
          message.type === 'output-line' &&
          message.stream === 'stderr' &&
          String(message.line).includes('wasm missing')
      )
    ).to.equal(true)
  })
})
