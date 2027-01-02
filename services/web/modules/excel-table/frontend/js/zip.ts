// Reads the parts of a zip file, which an .xlsx and an .ods file are

import { FileProblem } from './sheet'

type Entry = {
  method: number
  isLocked: boolean
  packed: number
  size: number
  at: number
}

/** A workbook has some dozens of parts */
const MAX_ENTRIES = 5000
/** The largest part that is read, unpacked */
export const MAX_PART = 64 * 1024 * 1024

const END = 0x06054b50
const DIRECTORY = 0x02014b50
const LOCAL = 0x04034b50

export class Zip {
  private entries = new Map<string, Entry>()
  private view: DataView

  constructor(private bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    this.readDirectory()
  }

  get names() {
    return [...this.entries.keys()]
  }

  has(name: string) {
    return this.entries.has(name.toLowerCase())
  }

  private readDirectory() {
    const { view } = this
    const { byteLength } = view
    let end = -1
    // a comment of up to 64 KB can follow
    for (let i = byteLength - 22; i >= Math.max(0, byteLength - 65557); i--) {
      if (view.getUint32(i, true) === END) {
        end = i
        break
      }
    }
    if (end === -1) throw new FileProblem('damaged')
    const count = view.getUint16(end + 10, true)
    let at = view.getUint32(end + 16, true)
    if (count > MAX_ENTRIES) throw new FileProblem('too_large')
    const names = new TextDecoder()
    for (let i = 0; i < count; i++) {
      if (at + 46 > byteLength || view.getUint32(at, true) !== DIRECTORY) {
        throw new FileProblem('damaged')
      }
      const nameLength = view.getUint16(at + 28, true)
      const name = names.decode(
        this.bytes.subarray(at + 46, at + 46 + nameLength)
      )
      this.entries.set(
        name.replace(/\\/g, '/').replace(/^\//, '').toLowerCase(),
        {
          isLocked: (view.getUint16(at + 8, true) & 1) === 1,
          method: view.getUint16(at + 10, true),
          packed: view.getUint32(at + 20, true),
          size: view.getUint32(at + 24, true),
          at: view.getUint32(at + 42, true),
        }
      )
      at +=
        46 +
        nameLength +
        view.getUint16(at + 30, true) +
        view.getUint16(at + 32, true)
    }
  }

  /**
   * The bytes of a part, or null when there is none. What a part says about
   * its size is not trusted: reading stops at `most` bytes.
   */
  async read(name: string, most = MAX_PART) {
    const entry = this.entries.get(name.toLowerCase())
    if (!entry) return null
    if (entry.isLocked) throw new FileProblem('locked')
    const { at, packed, method } = entry
    if (
      at + 30 > this.view.byteLength ||
      this.view.getUint32(at, true) !== LOCAL
    ) {
      throw new FileProblem('damaged')
    }
    const start =
      at +
      30 +
      this.view.getUint16(at + 26, true) +
      this.view.getUint16(at + 28, true)
    const data = this.bytes.subarray(start, start + packed)
    if (data.length < packed) throw new FileProblem('damaged')
    if (method === 0) {
      return { bytes: data.subarray(0, most), isCut: data.length > most }
    }
    if (method !== 8) throw new FileProblem('damaged')
    return await inflate(data, most)
  }

  /** The text of a part that has to be there whole */
  async text(name: string) {
    const part = await this.read(name)
    if (!part) return null
    if (part.isCut) throw new FileProblem('too_large')
    return decoded(part.bytes)
  }
}

async function inflate(data: Uint8Array, most: number) {
  let unpacker: DecompressionStream
  try {
    unpacker = new DecompressionStream('deflate-raw')
  } catch {
    throw new FileProblem('old_browser')
  }
  // One transform can inflate everything it is handed before we read it.
  // Feed small pieces so cancellation also limits the work in that transform.
  let offset = 0
  const packed = new ReadableStream<BufferSource>({
    pull(controller) {
      const end = Math.min(data.length, offset + 4096)
      controller.enqueue(data.subarray(offset, end) as BufferSource)
      offset = end
      if (offset === data.length) controller.close()
    },
  })
  const reader = packed.pipeThrough(unpacker).getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  let isCut = false
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.length
      if (size > most) {
        isCut = true
        reader.cancel().catch(() => {})
        break
      }
    }
  } catch {
    throw new FileProblem('damaged')
  }
  const bytes = new Uint8Array(Math.min(size, most))
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk.subarray(0, bytes.length - at), at)
    at += chunk.length
    if (at >= bytes.length) break
  }
  return { bytes, isCut }
}

/** Text in UTF-8, or in the encoding that its first bytes show */
export function decoded(bytes: Uint8Array) {
  const encoding =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? 'utf-16le'
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? 'utf-16be'
        : 'utf-8'
  return new TextDecoder(encoding).decode(bytes)
}
