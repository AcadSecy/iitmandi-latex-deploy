import type { Folder } from '../../../../types/folder'
import { maskComments } from '../../../page-setup/frontend/js/preamble'

export type Picture = {
  /** Where it is in the project */
  path: string
  name: string
  /** Shown as it is, or as a file tile */
  kind: 'image' | 'pdf' | 'eps'
  /** Whether LaTeX can't find a file with this name */
  badName: boolean
}

const KINDS: Record<string, Picture['kind']> = {
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  pdf: 'pdf',
  eps: 'eps',
}
const UNUSABLE = /\.(?:gif|webp|svg|bmp|tiff?|heic|avif)$/i

// These end the name, start a comment or count as one space
const BAD_NAME = /["%#{}\\]|\s{2}|^\s|\s$/

/** The pictures of the project, and the names of those LaTeX can't show */
export function picturesIn(root: Folder) {
  const pictures: Picture[] = []
  const unusable: string[] = []
  const visit = (folder: Folder, prefix: string) => {
    for (const { name } of folder.fileRefs ?? []) {
      const path = prefix + name
      const kind = KINDS[name.slice(name.lastIndexOf('.') + 1).toLowerCase()]
      if (kind && name.includes('.')) {
        pictures.push({ path, name, kind, badName: BAD_NAME.test(path) })
      } else if (UNUSABLE.test(name)) {
        unusable.push(path)
      }
    }
    for (const child of folder.folders ?? []) {
      visit(child, `${prefix}${child.name}/`)
    }
  }
  visit(root, '')
  pictures.sort((a, b) =>
    a.path.localeCompare(b.path, undefined, { numeric: true })
  )
  return { pictures, unusable }
}

const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

/** A path seen from a folder, such as ../images/a.png. Folders end with a /. */
function relative(path: string, folder: string) {
  const from = folder.split('/').filter(Boolean)
  const to = path.split('/')
  while (from.length > 0 && to.length > 1 && from[0] === to[0]) {
    from.shift()
    to.shift()
  }
  return '../'.repeat(from.length) + to.join('/')
}

/** A folder named in the main file, as a path in the project */
function resolve(folder: string, name: string): string | null {
  const parts = folder.split('/').filter(Boolean)
  for (const part of name.split('/')) {
    if (part === '..') {
      if (parts.pop() === undefined) return null
    } else if (part && part !== '.') parts.push(part)
  }
  return parts.map(part => `${part}/`).join('')
}

/** The folders of \graphicspath in the order that LaTeX looks in them */
export function graphicsFolders(main: string, mainPath: string) {
  const lists = [
    ...maskComments(main).matchAll(
      /\\graphicspath\s*\{((?:\s*\{[^{}]*\}\s*)*)\}/g
    ),
  ]
  // a second one takes the place of the first
  const list = lists[lists.length - 1]?.[1] ?? ''
  return (
    [...list.matchAll(/\{([^{}]*)\}/g)]
      .map(match => match[1].trim())
      // without the / at the end it is the start of a name, not a folder
      .filter(folder => folder.endsWith('/') && !folder.startsWith('/'))
      .map(folder => resolve(folderOf(mainPath), folder))
      .filter(folder => folder !== null)
  )
}

/**
 * What \includegraphics needs to find a picture. LaTeX runs in the folder of
 * the main file and looks there first, then in the folders of \graphicspath.
 */
export function latexPath(
  path: string,
  mainPath: string,
  folders: string[],
  exists: (path: string) => boolean
) {
  const own = folderOf(mainPath)
  const index = folders.indexOf(folderOf(path))
  const name = path.slice(folderOf(path).length)
  const hidden = [own, ...folders.slice(0, Math.max(0, index))].some(
    folder => folder !== folderOf(path) && exists(folder + name)
  )
  return index !== -1 && !hidden ? name : relative(path, own)
}

const MOST_BYTES = 12 * 1024 * 1024

/** Width divided by height, from the text of a PDF or EPS file */
export function ratioInFile(text: string, kind: 'pdf' | 'eps') {
  const box = (name: string) => {
    const number = '\\s*(-?[\\d.]+)'
    return new RegExp(name + number.repeat(4)).exec(text)
  }
  const found =
    kind === 'eps'
      ? (box('%%HiResBoundingBox:') ?? box('%%BoundingBox:'))
      : // LaTeX takes the part that a cropped page shows
        (box('/CropBox\\s*\\[') ?? box('/MediaBox\\s*\\['))
  if (!found) return null
  const [x1, y1, x2, y2] = found.slice(1).map(Number)
  const ratio = Math.abs((x2 - x1) / (y2 - y1))
  const turned =
    kind === 'pdf' && /\/Rotate\s+-?(?:90|270)\b/.test(text) ? 1 / ratio : ratio
  return turned > 0.02 && turned < 50 ? turned : null
}

/** Width divided by height of a PDF or EPS file, or null when it is unknown */
export async function readRatio(
  url: string,
  kind: 'pdf' | 'eps',
  signal?: AbortSignal
) {
  const response = await fetch(url, { signal })
  if (!response.ok) return null
  const blob = await response.blob()
  if (blob.size > MOST_BYTES) return null
  const text = new TextDecoder('latin1').decode(await blob.arrayBuffer())
  return ratioInFile(text, kind)
}
