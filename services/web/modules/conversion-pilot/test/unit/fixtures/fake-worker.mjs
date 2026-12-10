// Stands in for worker/convert.py in the job manager's tests:
//   node fake-worker.mjs MODE INPUT SCRATCH
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import Path from 'node:path'

const [mode, input, scratch] = process.argv.slice(2)

const textPage = {
  page: 1,
  route: 'text',
  textLayer: 'full',
  size: [595, 842],
  rotation: 0,
  parts: [{ text: 'Synthetic notes: 50% of x_1 & {y}.', box: [72, 72, 400, 90] }],
  leftOut: [],
  warnings: [{ code: 'columns', message: 'Page 1 has two columns.' }],
  quality: {},
  preview: { file: 'page-1.png', width: 778, height: 1100 },
}

function print(result) {
  process.stdout.write(JSON.stringify(result))
}

switch (mode) {
  case 'text':
    fs.mkdirSync(Path.join(scratch, 'previews'))
    fs.writeFileSync(Path.join(scratch, 'previews', 'page-1.png'), 'png')
    fs.writeFileSync(Path.join(scratch, 'seen-input'), fs.readFileSync(input))
    print({ ok: true, kind: 'pdf', poppler: 'fake', recognizer: null, pages: [textPage] })
    break
  case 'scan':
    print({
      ok: true,
      kind: 'pdf',
      recognizer: null,
      pages: [
        {
          ...textPage,
          route: 'ocr',
          parts: [{ ocr: 1, box: [0, 0, 595, 842], whole: true, status: 'unavailable' }],
          warnings: [{ code: 'no-text-layer', message: 'no text layer' }],
        },
      ],
    })
    break
  case 'photo':
    print({
      ok: true,
      kind: 'image',
      format: 'jpeg',
      recognizer: { name: 'stub' },
      pages: [
        {
          page: 1,
          route: 'photo',
          parts: [{ ocr: 1, box: [0, 0, 10, 10], whole: true, status: 'recognised', tex: 'E = mc^2' }],
          leftOut: [],
          warnings: [],
          preview: { file: null, width: 10, height: 10 },
        },
      ],
    })
    break
  case 'garbage':
    process.stdout.write('Traceback (most recent call last): not JSON')
    process.exitCode = 1
    break
  case 'flood':
    process.stdout.write('x'.repeat(9 * 1024 * 1024))
    break
  case 'sleep':
    setTimeout(() => {}, 60_000)
    break
  case 'stubborn':
    // ignores SIGTERM, as a worker stuck in a system call might
    process.on('SIGTERM', () => {})
    fs.writeFileSync(Path.join(scratch, 'ready'), '')
    setTimeout(() => {}, 60_000)
    break
  case 'child': {
    // a tool in the worker's process group, as Poppler would be
    const child = spawn('sleep', ['60'], { stdio: 'ignore' })
    fs.writeFileSync(Path.join(scratch, 'child.pid'), String(child.pid))
    setTimeout(() => {}, 60_000)
    break
  }
  default:
    if (mode.startsWith('refuse:')) {
      print({ ok: false, code: mode.slice(7), message: 'refused' })
      process.exitCode = 2
    } else {
      throw new Error(`unknown mode ${mode}`)
    }
}
