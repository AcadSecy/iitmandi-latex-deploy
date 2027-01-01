import type { ProjectSnapshot } from '@/infrastructure/project-snapshot'

/** Far more than the readings that the tool takes; a log of hours is larger */
export const MAX_BYTES = 2 * 1024 * 1024

export class FileTooLarge extends Error {}

/** A whole data file of the project */
export async function readDataFile(
  snapshot: ProjectSnapshot,
  path: string
): Promise<string> {
  if (snapshot.getDocPaths().includes(path)) {
    return snapshot.getDocContents(path) ?? ''
  }
  const text = await snapshot.getBinaryFileContents(path, {
    // one more, to see that there is more
    maxSize: MAX_BYTES + 1,
  })
  if (typeof text !== 'string') throw new Error(`no text in ${path}`)
  if (text.length > MAX_BYTES) throw new FileTooLarge(path)
  return text
}
