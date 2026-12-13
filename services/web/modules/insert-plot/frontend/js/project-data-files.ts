import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'

const DATA_FILE = /\.(?:csv|tsv)$/i
// Enough for the header row of any reasonable data file
const MAX_BYTES = 64 * 1024

/** The paths of the .csv and .tsv files in the project, docs or not */
export async function listDataFiles(snapshot: ProjectSnapshot) {
  await snapshot.refresh()
  const paths = [
    ...snapshot.getDocPaths(),
    ...snapshot.getBinaryFilePathsWithHash().map(file => file.path),
  ]
  return paths
    .filter(path => DATA_FILE.test(path))
    .sort((a, b) => a.localeCompare(b))
}

/** The start of a data file in the project */
export async function readDataFileStart(
  snapshot: ProjectSnapshot,
  path: string
): Promise<string> {
  if (snapshot.getDocPaths().includes(path)) {
    return snapshot.getDocContents(path) ?? ''
  }
  const text = await snapshot.getBinaryFileContents(path, {
    maxSize: MAX_BYTES,
  })
  return typeof text === 'string' ? text : ''
}
