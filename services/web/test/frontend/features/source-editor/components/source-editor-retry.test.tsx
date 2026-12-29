import Module from 'node:module'
import { act, render, screen } from '@testing-library/react'
import { expect } from 'chai'
import sinon from 'sinon'

const flush = () => new Promise<void>(resolve => setImmediate(resolve))

describe('SourceEditor chunk retry', function () {
  afterEach(function () {
    sinon.restore()
  })

  it('retries loading CodeMirrorEditor once after a ChunkLoadError', async function () {
    const clock = sinon.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout'],
    })
    const sourceEditorPath =
      require.resolve('@/features/source-editor/components/source-editor')
    delete require.cache[sourceEditorPath]

    const origRequire = Module.prototype.require
    let attempts = 0
    sinon.stub(Module.prototype, 'require').callsFake(function (
      this: NodeModule,
      id: string
    ) {
      if (id === './codemirror-editor') {
        attempts++
        if (attempts === 1) {
          const err = new Error('Loading chunk codemirror-editor failed')
          err.name = 'ChunkLoadError'
          throw err
        }
        return {
          __esModule: true,
          default: () => <div data-testid="editor-loaded">Editor</div>,
        }
      }
      return origRequire.call(this, id)
    })

    try {
      const SourceEditor = require(sourceEditorPath).default
      render(<SourceEditor />)

      for (let i = 0; i < 5 && attempts === 0; i++) {
        await act(async () => {
          await flush()
        })
      }
      expect(attempts).to.equal(1)

      await act(async () => {
        clock.tick(1000)
        await flush()
      })
      for (let i = 0; i < 5 && !screen.queryByTestId('editor-loaded'); i++) {
        await act(async () => {
          await flush()
        })
      }

      expect(attempts).to.equal(2)
      expect(screen.getByTestId('editor-loaded')).to.exist
    } finally {
      clock.restore()
      delete require.cache[sourceEditorPath]
    }
  })
})
