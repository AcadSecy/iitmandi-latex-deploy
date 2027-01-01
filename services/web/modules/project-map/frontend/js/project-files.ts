import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'

const SOURCES = /\.(?:tex|ltx|rnw|tikz|pgf|bbl|sty|cls|bib)$/i
// Larger ones are data or drawings, not text that somebody wrote
const MAX_BYTES = 4 * 1024 * 1024

/** The text of every file that the map is made from */
export async function readProjectFiles(snapshot: ProjectSnapshot) {
  await snapshot.refresh()
  const files = new Map<string, string>()
  for (const path of snapshot.getDocPaths()) {
    if (!SOURCES.test(path)) continue
    files.set(path, snapshot.getDocContents(path) ?? '')
  }
  // Bibliographies that were uploaded or come from a reference manager
  await Promise.all(
    snapshot.getBinaryFilePathsWithHash().map(async ({ path, size }) => {
      if (!SOURCES.test(path) || size > MAX_BYTES) return
      const text = await snapshot.getBinaryFileContents(path).catch(() => null)
      if (typeof text === 'string' && !text.includes('\0')) {
        files.set(path, text)
      }
    })
  )
  return files
}

/** Lets the page draw and answer whenever the work has taken a while */
export function pauser(longest = 12) {
  let last = performance.now()
  return async () => {
    if (performance.now() - last < longest) return
    await new Promise(resolve => setTimeout(resolve))
    last = performance.now()
  }
}
