import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'

const MAX_BYTES = 6 * 1024 * 1024
/** Files that the project keeps as they were uploaded, but that hold text */
const TEXTS =
  /\.(?:tex|ltx|rnw|bib|bbl|bst|cls|sty|txt|md|csv|tsv|dat|json|ya?ml|xml|html?|py|ipynb|r|m|c|h|cpp|java|js|ts|sh|svg|tikz|pgf|log)$/i

/** The paths of the files that can be compared, sorted by name */
export function textPaths(snapshot: ProjectSnapshot) {
  return [
    ...snapshot.getDocPaths(),
    ...snapshot
      .getBinaryFilePathsWithHash()
      .filter(({ path, size }) => TEXTS.test(path) && size <= MAX_BYTES)
      .map(({ path }) => path),
  ].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}

export async function readPath(snapshot: ProjectSnapshot, path: string) {
  const text =
    snapshot.getDocContents(path) ??
    (await snapshot.getBinaryFileContents(path, { maxSize: MAX_BYTES }))
  return typeof text === 'string' && !text.includes('\0') ? text : null
}

/** The text of a file from the computer, or null when it is none */
export async function readFile(file: Blob): Promise<string | null> {
  if (file.size > MAX_BYTES) return null
  const bytes = await new Promise<ArrayBuffer>((resolve, reject) => {
    const reader = new window.FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
  let text: string
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    text = new TextDecoder('windows-1252').decode(bytes)
  }
  return text.includes('\0') ? null : text
}

const OLD =
  /(?:^|[-_ .(])(?:old|older|backup|bak|copy|orig|original|previous|prev|last|alt|draft|v?\d+|first)(?:[-_ .)]|$)/i
const nameOf = (path: string) => path.replace(/^.*\//, '')
const stemOf = (path: string) =>
  nameOf(path)
    .replace(/\.[^.]*$/, '')
    .toLowerCase()
const wordsOf = (path: string) =>
  stemOf(path)
    .split(/[^\p{L}]+/u)
    .filter(word => word && !OLD.test(word) && !/^(?:new|final|v)$/.test(word))
    .join(' ')

/** Another version of the open file, such as main-old.tex for main.tex */
export function suggestPair(
  paths: string[],
  open: string | null
): { before: string | null; after: string | null } {
  if (!open || !paths.includes(open)) return { before: null, after: null }
  const extension = /\.[^./]*$/.exec(open)?.[0].toLowerCase()
  const words = wordsOf(open)
  const other = paths.find(
    path =>
      path !== open &&
      path.toLowerCase().endsWith(extension ?? '') &&
      words !== '' &&
      wordsOf(path) === words
  )
  if (!other) return { before: null, after: open }
  const isOpenOld = OLD.test(stemOf(open)) && !OLD.test(stemOf(other))
  return isOpenOld
    ? { before: open, after: other }
    : { before: other, after: open }
}
