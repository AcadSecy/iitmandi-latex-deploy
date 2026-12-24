import { expect } from 'chai'
import { formatSize } from '../../frontend/js/storage-status'

const MB = 1024 * 1024

describe('formatSize', function () {
  for (const [bytes, text] of [
    [0, '0.0 MB'],
    [1.25 * MB, '1.3 MB'],
    [9.94 * MB, '9.9 MB'],
    [9.96 * MB, '10 MB'],
    [50 * MB, '50 MB'],
    [1023.4 * MB, '1023 MB'],
    [1023.6 * MB, '1.0 GB'],
    [1024 * MB, '1.0 GB'],
    [9.97 * 1024 * MB, '10 GB'],
    [25 * 1024 * MB, '25 GB'],
  ] as const) {
    it(`writes ${bytes} bytes as ${text}`, function () {
      expect(formatSize(bytes)).to.equal(text)
    })
  }
})
