import { SearchQuery } from '@codemirror/search'
import { findReplacements, ShareJsTextOp, toShareJsOps } from './replace'

export const REPLACE_IN_DOCUMENT_EVENT = 'editor:replace-in-document'

/**
 * Sent to the editor for the document it shows. The editor sets `replaced`
 * to the number of replacements it made; it stays unset if no editor showing
 * that document could make them.
 */
export type ReplaceInDocumentRequest = {
  docId: string
  query: SearchQuery
  replace: string
  replaced?: number
}

export const replaceInOpenEditor = (
  docId: string,
  query: SearchQuery,
  replace: string
) => {
  const request: ReplaceInDocumentRequest = { docId, query, replace }
  window.dispatchEvent(
    new CustomEvent(REPLACE_IN_DOCUMENT_EVENT, { detail: request })
  )
  return request.replaced ?? null
}

/** The parts of a DocumentContainer that replacing in a closed file uses. */
export type ReplaceableDoc = {
  join(callback: (error?: Error) => void): void
  isHistoryOT(): boolean
  getSnapshot(): unknown
  setTrackChangesUserId(userId: string | null): void
  submitOp(...ops: ShareJsTextOp[]): void
  flush(): void
  hasBufferedOps(): boolean | undefined
  leaveAndCleanUpPromise(): Promise<void>
  on(event: string, callback: (...args: any[]) => void): void
  off(event: string, callback: (...args: any[]) => void): void
  cm6?: unknown
}

export type ReplaceTarget = { path: string; docId: string }

export type ReplaceAllOptions = {
  targets: ReplaceTarget[]
  query: SearchQuery
  replace: string
  /** The document open in the editor, changed through the editor */
  currentDocId: string | null
  replaceInCurrentDoc: (
    docId: string,
    query: SearchQuery,
    replace: string
  ) => number | null
  getDocument: (docId: string) => ReplaceableDoc | undefined
  /** Set for a reviewer, or when track changes is on for this user */
  trackChangesUserId: string | null
  timeoutMs?: number
  pollMs?: number
  onProgress?: (done: number, total: number) => void
}

export type ReplaceAllResult = {
  replacedMatches: number
  replacedFiles: number
  failedPaths: string[]
}

class ReplaceError extends Error {}

const withTimeout = <T>(promise: Promise<T>, timeoutMs: number) =>
  new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(
      () => reject(new ReplaceError('timed out')),
      timeoutMs
    )
    promise.then(
      value => {
        window.clearTimeout(timer)
        resolve(value)
      },
      error => {
        window.clearTimeout(timer)
        reject(error)
      }
    )
  })

const join = (doc: ReplaceableDoc) =>
  new Promise<void>((resolve, reject) => {
    doc.join(error => (error ? reject(error) : resolve()))
  })

const untilSaved = (doc: ReplaceableDoc, pollMs: number) =>
  new Promise<void>(resolve => {
    const check = () => {
      if (doc.hasBufferedOps()) {
        window.setTimeout(check, pollMs)
      } else {
        resolve()
      }
    }
    check()
  })

/**
 * Replace in a file that is not open in the editor: join it, make every
 * replacement as one ShareJS operation, wait for the server to acknowledge
 * it, then leave. Returns the number of replacements made.
 */
const replaceInClosedDoc = async (
  doc: ReplaceableDoc,
  options: ReplaceAllOptions
) => {
  const { query, replace, trackChangesUserId } = options
  const timeoutMs = options.timeoutMs ?? 30_000
  const pollMs = options.pollMs ?? 100

  let failure: unknown = null
  const onError = (error: unknown) => {
    failure = error ?? new ReplaceError('document error')
  }
  doc.on('error', onError)

  try {
    await withTimeout(join(doc), timeoutMs)

    // the newer history document type has no ShareJS text operations
    if (doc.isHistoryOT()) {
      throw new ReplaceError('unsupported document type')
    }

    const content = doc.getSnapshot()
    if (typeof content !== 'string') {
      throw new ReplaceError('no document content')
    }

    const replacements = findReplacements(content, query, replace)
    if (replacements.length > 0) {
      doc.setTrackChangesUserId(trackChangesUserId)
      doc.submitOp(...toShareJsOps(content, replacements))
      doc.flush()
      await withTimeout(untilSaved(doc, pollMs), timeoutMs)
    }

    if (failure) {
      throw failure
    }

    return replacements.length
  } finally {
    doc.off('error', onError)
    // Leave unless the user opened this file in the editor meanwhile, in
    // which case the editor now owns this instance.
    if (!doc.cm6) {
      doc.leaveAndCleanUpPromise().catch(() => {})
    }
  }
}

/**
 * Replace every match of the query in the given files, one file at a time.
 * The file open in the editor is changed through the editor, so the change
 * shows at once and can be undone there; other files are joined in the
 * background.
 */
export const replaceAll = async (
  options: ReplaceAllOptions
): Promise<ReplaceAllResult> => {
  const result: ReplaceAllResult = {
    replacedMatches: 0,
    replacedFiles: 0,
    failedPaths: [],
  }

  let done = 0
  for (const { path, docId } of options.targets) {
    let replaced: number | null = null
    try {
      if (docId === options.currentDocId) {
        replaced = options.replaceInCurrentDoc(
          docId,
          options.query,
          options.replace
        )
      } else {
        const doc = options.getDocument(docId)
        if (doc) {
          replaced = await replaceInClosedDoc(doc, options)
        }
      }
    } catch {
      replaced = null
    }

    if (replaced == null) {
      result.failedPaths.push(path)
    } else if (replaced > 0) {
      result.replacedMatches += replaced
      result.replacedFiles += 1
    }

    done += 1
    options.onProgress?.(done, options.targets.length)
  }

  return result
}
