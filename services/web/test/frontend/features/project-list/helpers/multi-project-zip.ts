// @ts-expect-error archiver has no type declarations
import archiver from 'archiver'
import { PassThrough } from 'node:stream'

type Entry = { name: string; content: Buffer | string }

// Each entry is appended as a stream, as createZipStreamForMultipleProjects
// does, so the sizes are only known in the central directory.
export async function buildZip(entries: Entry[], options = {}) {
  const archive = archiver('zip', options)
  const chunks: Buffer[] = []
  archive.on('data', (chunk: Buffer) => chunks.push(chunk))
  const ended = new Promise((resolve, reject) => {
    archive.on('end', resolve)
    archive.on('error', reject)
  })
  for (const { name, content } of entries) {
    const stream = new PassThrough()
    archive.append(stream, { name })
    stream.end(content)
  }
  archive.finalize()
  await ended
  return Buffer.concat(chunks)
}

export function projectZip(text = 'Hello') {
  return buildZip([
    { name: 'main.tex', content: `\\documentclass{article}\n${text}` },
  ])
}

export function zipFile(content: Buffer, name = 'Overleaf Projects.zip') {
  return new File([new Uint8Array(content)], name, { type: 'application/zip' })
}
