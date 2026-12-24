import { describe, expect, it } from 'vitest'
import {
  createOutputReader,
  WorkerOutputError,
} from '../../../app/src/WorkerOutput.mjs'
import { line, png } from '../fixtures/fake-clsi.mjs'

function read(chunks, maxPages = 5) {
  const progress = []
  const previews = []
  const reader = createOutputReader({
    maxPages,
    onProgress: value => progress.push(value),
    onPreview: value => previews.push(value),
  })
  for (const chunk of [chunks].flat()) reader.write(Buffer.from(chunk))
  return { progress, previews, result: reader.result() }
}

const RESULT = line({ type: 'result' }, Buffer.from('{"ok":true,"pages":[]}'))
const preview = (fields = {}, data = png(20, 30)) =>
  line({ type: 'preview', page: 1, width: 20, height: 30, ...fields }, data)

describe('createOutputReader', function () {
  it('reads progress, previews and the result, however the output is cut', function () {
    const all = Buffer.concat([
      line({ type: 'progress', step: 'reading', done: 1, total: 3 }),
      preview(),
      preview({ page: 2 }),
      RESULT,
    ])
    for (const size of [1, 7, 64, all.length]) {
      const chunks = []
      for (let at = 0; at < all.length; at += size) chunks.push(all.subarray(at, at + size))
      const { progress, previews, result } = read(chunks)
      expect(progress).to.deep.equal([{ step: 'reading', done: 1, total: 3 }])
      expect(previews.map(({ page, width, height }) => [page, width, height])).to.deep.equal([
        [1, 20, 30],
        [2, 20, 30],
      ])
      expect(previews[1].data.equals(png(20, 30))).to.equal(true)
      expect(result).to.deep.equal({ ok: true, pages: [] })
    }
  })

  it('has no result until there is one', function () {
    expect(read(line({ type: 'progress', step: 'reading', done: 0, total: 1 })).result).to.equal(null)
    expect(read(RESULT.subarray(0, RESULT.length - 1)).result).to.equal(null)
  })

  it.each([
    ['text that is not a frame', 'Traceback (most recent call last):\n'],
    ['a header without an end', 'x'.repeat(2000)],
    ['an unknown type', '{"type":"file","name":"../../x"}\n'],
    ['null', 'null\n'],
    ['an unknown step', '{"type":"progress","step":"<b>","done":0,"total":1}\n'],
    ['more done than there is', '{"type":"progress","step":"reading","done":2,"total":1}\n'],
    ['a page outside the document', preview({ page: 6 })],
    ['page 0', preview({ page: 0 })],
    ['a page that is not a number', preview({ page: '../1' })],
    ['a page twice', Buffer.concat([preview(), preview()])],
    ['a preview that is not a PNG', preview({}, Buffer.from('<svg onload="alert(1)">'.padEnd(80)))],
    ['a preview of another size', preview({ width: 21 })],
    ['a very large preview', '{"type":"preview","page":1,"width":20,"height":30,"bytes":99999999}\n'],
    ['a very large result', '{"type":"result","bytes":999999999}\n'],
    ['a result without a size', '{"type":"result"}\n'],
    ['a negative size', '{"type":"result","bytes":-5}\n'],
    ['a result that is not JSON', line({ type: 'result' }, Buffer.from('nonsense'))],
    ['a result that is not an object', line({ type: 'result' }, Buffer.from('null'))],
    ['anything after the result', Buffer.concat([RESULT, RESULT])],
  ])('refuses %s', function (_name, output) {
    expect(() => read(output)).to.throw(WorkerOutputError)
  })
})
