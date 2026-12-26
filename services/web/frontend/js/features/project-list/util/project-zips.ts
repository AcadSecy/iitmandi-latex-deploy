import { Project } from '../../../../../types/project/dashboard/api'
import { readUploadBytes } from '@/shared/utils/upload-transport'

// A download of several projects is a .zip that holds one .zip per project,
// named after the project (see createZipStreamForMultipleProjects). Names can
// repeat, because two projects can have the same name.
export type ProjectZip = {
  name: string
  size: number
  compressedSize: number
  method: number
  headerOffset: number
}

const LOCAL_HEADER_SIGNATURE = 0x04034b50
const DIRECTORY_ENTRY_SIGNATURE = 0x02014b50
const DIRECTORY_END_SIGNATURE = 0x06054b50
const LOCAL_HEADER_BYTES = 30
const DIRECTORY_ENTRY_BYTES = 46
const DIRECTORY_END_BYTES = 22
const MAX_COMMENT_BYTES = 0xffff
const MAX_DIRECTORY_BYTES = 1024 * 1024
// Small enough that the size check in inflate runs before much is unpacked
const INFLATE_SLICE_BYTES = 16 * 1024
const MAX_PROJECT_NAME_LENGTH = 150
const STORED = 0
const DEFLATED = 8

// Not projects: what macOS and Windows add when someone unpacks the download
// and packs it again, and the note of createZipStreamForMultipleProjects on a
// project that it could not read
const OTHER_ENTRY_RX =
  /(^|\/)(__MACOSX\/.*|\.DS_Store|\._[^/]*|Thumbs\.db|desktop\.ini)$| - not downloaded\.txt$|\/$/i

async function readView(file: Blob, start: number, end: number) {
  const bytes = await readUploadBytes(file.slice(start, end))
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

// Lists the project zips in a download of several projects. They can be in one
// folder, from packing the download again. Returns null for any other file, such
// as the .zip of a single project.
export async function readProjectZips(
  file: Blob
): Promise<ProjectZip[] | null> {
  const tail = await readView(
    file,
    Math.max(0, file.size - DIRECTORY_END_BYTES - MAX_COMMENT_BYTES),
    file.size
  )
  let end = tail.byteLength - DIRECTORY_END_BYTES
  while (end >= 0 && tail.getUint32(end, true) !== DIRECTORY_END_SIGNATURE) {
    end--
  }
  if (end < 0) return null

  const entryCount = tail.getUint16(end + 10, true)
  const directorySize = tail.getUint32(end + 12, true)
  const directoryOffset = tail.getUint32(end + 16, true)
  if (directorySize > MAX_DIRECTORY_BYTES) return null

  const directory = await readView(
    file,
    directoryOffset,
    directoryOffset + directorySize
  )
  const zips: ProjectZip[] = []
  const folders = new Set<string>()
  let position = 0
  for (let i = 0; i < entryCount; i++) {
    if (
      position + DIRECTORY_ENTRY_BYTES > directory.byteLength ||
      directory.getUint32(position, true) !== DIRECTORY_ENTRY_SIGNATURE
    ) {
      return null
    }
    const nameStart = position + DIRECTORY_ENTRY_BYTES
    const nameEnd = nameStart + directory.getUint16(position + 28, true)
    if (nameEnd > directory.byteLength) return null
    const fileName = new TextDecoder().decode(
      new Uint8Array(
        directory.buffer,
        directory.byteOffset + nameStart,
        nameEnd - nameStart
      )
    )
    const isProject = !OTHER_ENTRY_RX.test(fileName)
    if (isProject) {
      const [, folder, name] =
        fileName.match(/^((?!\.\.(?:\/|$))[^/\\]+\/)?([^/\\]+)$/s) ?? []
      if (!/\.zip$/i.test(fileName) || !name) return null
      zips.push({
        name: name.slice(0, -'.zip'.length),
        method: directory.getUint16(position + 10, true),
        compressedSize: directory.getUint32(position + 20, true),
        size: directory.getUint32(position + 24, true),
        headerOffset: directory.getUint32(position + 42, true),
      })
      folders.add(folder ?? '')
    }
    position =
      nameEnd +
      directory.getUint16(position + 30, true) +
      directory.getUint16(position + 32, true)
  }
  return zips.length > 0 && folders.size === 1 ? zips : null
}

// Keep the zero-width joiner and non-joiner where Indic/Arabic words and emoji
// sequences need them (see JOINER_IN_WORD_RE in app/src/infrastructure/Sanitize.mjs).
const JOINED_SCRIPTS = [
  'Arabic',
  'Bengali',
  'Devanagari',
  'Gujarati',
  'Gurmukhi',
  'Kannada',
  'Malayalam',
  'Oriya',
  'Sinhala',
  'Tamil',
  'Telugu',
]
  .map(script => `\\p{Script=${script}}`)
  .join('')
const JOINER_IN_WORD_RE = new RegExp(
  `(?<=[${JOINED_SCRIPTS}])[\\u200C\\u200D](?=[${JOINED_SCRIPTS}]|\\P{L}|$)|` +
    '(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\uFE0F])\\u200D(?=\\p{Extended_Pictographic})',
  'gu'
)

// The name of a project as the app stores it: without invisible characters
// other than in-word joiners, empty mapped to "Untitled", and cut to its
// maximum length (see fixProjectName). A zip that was packed on a Mac can also
// spell accented letters in another way.
function nameKey(name: string) {
  const clean = (text: string) =>
    text.replace(/\s+/g, ' ').replace(/[\p{Cc}\p{Cf}]/gu, '')
  let result = ''
  let end = 0
  for (const match of name.matchAll(JOINER_IN_WORD_RE)) {
    result += clean(name.slice(end, match.index)) + match[0]
    end = match.index + match[0].length
  }
  result = (result + clean(name.slice(end))).replace(/ +/g, ' ').trim()
  if (!result) return 'Untitled'
  return result.slice(0, MAX_PROJECT_NAME_LENGTH).trim().normalize('NFC')
}

// For each zip, the owned project that already has its name (newest when
// several share a name). Projects in the trash do not count: someone who threw
// an import away may want it again.
export function findExistingProjects(
  zips: ProjectZip[],
  projects: Project[]
): (Project | undefined)[] {
  const byName = new Map<string, Project>()
  for (const project of projects) {
    if (project.trashed || project.accessLevel !== 'owner') continue
    const key = nameKey(project.name)
    const current = byName.get(key)
    if (!current) {
      byName.set(key, project)
      continue
    }
    const currentTime = Date.parse(current.lastUpdated)
    const projectTime = Date.parse(project.lastUpdated)
    if (
      Number.isFinite(projectTime) &&
      (!Number.isFinite(currentTime) || projectTime > currentTime)
    ) {
      byName.set(key, project)
    }
  }
  return zips.map(zip => byName.get(nameKey(zip.name)))
}

// Never unpacks more than the size stated in the zip's directory, which the
// caller checks against the upload limit first.
export async function extractProjectZip(
  file: Blob,
  zip: ProjectZip
): Promise<Blob> {
  if (/[/\\]/.test(zip.name)) {
    throw new Error('project zip has a path for a name')
  }
  const header = await readView(
    file,
    zip.headerOffset,
    zip.headerOffset + LOCAL_HEADER_BYTES
  )
  if (
    header.byteLength < LOCAL_HEADER_BYTES ||
    header.getUint32(0, true) !== LOCAL_HEADER_SIGNATURE
  ) {
    throw new Error('project zip not found')
  }
  const start =
    zip.headerOffset +
    LOCAL_HEADER_BYTES +
    header.getUint16(26, true) +
    header.getUint16(28, true)
  const data = file.slice(start, start + zip.compressedSize)

  let content: Blob
  if (zip.method === STORED) {
    content = data
  } else if (zip.method === DEFLATED) {
    content = await inflate(data, zip.size)
  } else {
    throw new Error('project zip uses an unsupported compression method')
  }
  if (content.size !== zip.size) {
    throw new Error('project zip does not have its stated size')
  }
  return content
}

async function inflate(data: Blob, maxBytes: number): Promise<Blob> {
  const stream = new DecompressionStream('deflate-raw')
  const writer = stream.writable.getWriter()
  const writeAll = async () => {
    for (let start = 0; start < data.size; start += INFLATE_SLICE_BYTES) {
      const slice = data.slice(start, start + INFLATE_SLICE_BYTES)
      await writer.write(
        (await readUploadBytes(slice)) as Uint8Array<ArrayBuffer>
      )
    }
    await writer.close()
  }
  // A failure to read the file must reject the reads below. Errors in the data
  // already do.
  writeAll().catch(error => writer.abort(error).catch(() => {}))

  const reader = stream.readable.getReader()
  const chunks: BlobPart[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) return new Blob(chunks)
    total += value.byteLength
    if (total > maxBytes) {
      reader.cancel().catch(() => {})
      throw new Error('project zip is larger than its stated size')
    }
    chunks.push(value)
  }
}
