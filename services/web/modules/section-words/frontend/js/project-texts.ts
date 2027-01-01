import path from 'path-browserify'
import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import type { IncludedFileSnapshot } from '@/features/source-editor/utils/walk-included-files'

/** What counting needs of a project, in a form that a worker can be sent */
export type ProjectTexts = { paths: string[]; contents: Map<string, string> }

export function readTexts(
  snapshot: Pick<
    ProjectSnapshot,
    'getDocPaths' | 'getDocContents' | 'getBinaryFilePathsWithHash'
  >
): ProjectTexts {
  const docs = snapshot.getDocPaths()
  const contents = new Map<string, string>()
  for (const docPath of docs) {
    // Bibliographies are large and never read with \input
    if (/\.bib$/i.test(docPath)) continue
    const text = snapshot.getDocContents(docPath)
    if (text) contents.set(docPath, text)
  }
  return {
    paths: [
      ...docs,
      ...snapshot.getBinaryFilePathsWithHash().map(file => file.path),
    ],
    contents,
  }
}

/** Finds files just as ProjectSnapshot does */
export function fileFinder({
  paths,
  contents,
}: ProjectTexts): IncludedFileSnapshot {
  const known = new Set(paths)
  return {
    locateFile(filePath, currentPath = '/') {
      if (filePath.startsWith('/')) return null
      for (const base of currentPath === '/' ? ['/'] : ['/', currentPath]) {
        for (const extension of ['', '.tex']) {
          const found = path.resolve(base, filePath + extension).slice(1)
          if (known.has(found)) return found
        }
      }
      return null
    },
    getDocContents: docPath => contents.get(docPath) ?? null,
  }
}
