import { ProjectSnapshot } from '@/infrastructure/project-snapshot'
import { generateSHA1Hash } from '@/shared/utils/sha1'
import { AdvancedReferenceSearchResult, Changes } from './types'
import { debugConsole } from '@/utils/debugging'
import type { ReferenceWorkerResponse } from './references.worker'
import { v4 as uuid } from 'uuid'

const ONE_MB = 1024 * 1024
const MAX_BIB_DATA_SIZE = 6 * ONE_MB

export class ReferenceIndexer {
  private fileIndexHash: Map<string, string> = new Map()
  // Files that the data limit cut short or left out
  private incompletePaths: Set<string> = new Set()
  private worker: Worker
  private updateResolve: ((result: Set<string>) => void) | null = null
  private searchResolvers = new Map<
    string,
    (result: AdvancedReferenceSearchResult) => void
  >()

  constructor() {
    this.worker = new Worker(
      /* webpackChunkName: "references-worker" */
      new URL('./references.worker.ts', import.meta.url),
      { type: 'module' }
    )
    this.worker.addEventListener('message', evt => this.handleMessage(evt))
  }

  private handleMessage(event: MessageEvent) {
    const data = event.data as ReferenceWorkerResponse
    if (data.type === 'searchResult') {
      const searchResolver = this.searchResolvers.get(data.id)
      if (searchResolver) {
        searchResolver(data.result)
        this.searchResolvers.delete(data.id)
      }
    } else if (data.type === 'updateKeys' && this.updateResolve) {
      this.updateResolve(data.keys)
      this.updateResolve = null
    } else {
      debugConsole.warn('Received unknown message from worker:', data.type)
    }
  }

  async updateFromSnapshot(
    snapshot: Pick<
      ProjectSnapshot,
      | 'getDocPaths'
      | 'getDocContents'
      | 'getBinaryFilePathsWithHash'
      | 'getBinaryFileContents'
    >,
    {
      dataLimit = MAX_BIB_DATA_SIZE,
      signal,
    }: { dataLimit?: number; signal: AbortSignal }
  ): Promise<Set<string>> {
    const nextFileHashIndex = new Map(this.fileIndexHash)
    const previousPaths = new Set([
      ...this.fileIndexHash.keys(),
      ...this.incompletePaths,
    ])
    const nextIncompletePaths = new Set(this.incompletePaths)
    let dataBudget = dataLimit
    const docs = snapshot
      .getDocPaths()
      .filter(path => path.toLowerCase().endsWith('.bib'))

    const changes: Changes = { updates: [], deletes: [] }
    for (const path of docs) {
      previousPaths.delete(path)
      const fullContent = snapshot.getDocContents(path)
      if (fullContent == null) {
        continue
      }
      if (dataBudget <= 0) {
        // Not read again, but still complete if it was indexed whole earlier
        if (generateSHA1Hash(fullContent) === nextFileHashIndex.get(path)) {
          nextIncompletePaths.delete(path)
        } else {
          nextIncompletePaths.add(path)
        }
        continue
      }
      if (fullContent.length > dataBudget) {
        nextIncompletePaths.add(path)
      } else {
        nextIncompletePaths.delete(path)
      }
      const content = fullContent.slice(0, dataBudget)
      dataBudget -= content.length
      const hash = generateSHA1Hash(content)
      const possibleMatch = nextFileHashIndex.get(path)
      if (possibleMatch === undefined || possibleMatch !== hash) {
        // New or changed file
        nextFileHashIndex.set(path, hash)
        changes.updates.push({ path, content })
      }
    }

    const files = snapshot
      .getBinaryFilePathsWithHash()
      .filter(({ path }) => path.toLowerCase().endsWith('.bib'))
      .sort((a, b) => a.size - b.size)

    for (const { path, hash, size } of files) {
      if (signal.aborted) {
        debugConsole.warn('Aborted indexing references due to signal')
        return new Set()
      }

      previousPaths.delete(path)
      const canNowBeCompleted =
        nextIncompletePaths.has(path) && size <= dataBudget
      if (nextFileHashIndex.get(path) === hash && !canNowBeCompleted) {
        dataBudget -= size
        // Already indexed
        continue
      }
      if (size > dataBudget) {
        nextIncompletePaths.add(path)
      } else {
        nextIncompletePaths.delete(path)
      }
      if (dataBudget <= 0) {
        continue
      }
      const content = await snapshot.getBinaryFileContents(path, {
        maxSize: dataBudget,
      })
      dataBudget -= content.length
      nextFileHashIndex.set(path, hash)
      changes.updates.push({ path, content })
    }

    previousPaths.forEach(path => {
      // Deleted file
      changes.deletes.push(path)
      nextFileHashIndex.delete(path)
      nextIncompletePaths.delete(path)
    })

    if (dataBudget <= 0) {
      debugConsole.warn('Data budget exceeded while updating references index')
    }

    this.fileIndexHash = nextFileHashIndex
    this.incompletePaths = nextIncompletePaths

    this.worker.postMessage({
      type: 'update',
      changes,
    })

    return new Promise(resolve => {
      this.updateResolve = resolve
    })
  }

  async search(
    query: string,
    id: string = uuid()
  ): Promise<AdvancedReferenceSearchResult> {
    this.worker.postMessage({ id, type: 'search', query })
    const { promise, resolve } =
      Promise.withResolvers<AdvancedReferenceSearchResult>()
    this.searchResolvers.set(id, resolve)
    return { ...(await promise), incomplete: this.incompletePaths.size > 0 }
  }
}
