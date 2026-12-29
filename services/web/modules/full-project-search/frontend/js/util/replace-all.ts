import { SearchQuery } from '@codemirror/search'
import { hasTooManyTrackedChanges } from '@/features/source-editor/utils/tracked-changes-limit'
import { FileFilter } from './file-filter'
import {
  findReplacements,
  lengthAfter,
  ShareJsTextOp,
  toShareJsOps,
} from './replace'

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
  ranges?: { changes: any[] }
}

export type ReplaceTarget = { path: string; docId: string | null }

export type ReplaceAllOptions = {
  targets: ReplaceTarget[]
  /** When set, the targets it does not keep are left alone */
  fileFilter?: FileFilter | null
  query: SearchQuery
  replace: string
  /**
   * The document open in the editor, read again for every file: that one is
   * changed through the editor
   */
  getCurrentDocId: () => string | null
  replaceInCurrentDoc: (
    docId: string,
    query: SearchQuery,
    replace: string
  ) => number | null
  /** Whether an instance of the document is open already */
  isDocOpen: (docId: string) => boolean
  getDocument: (docId: string) => ReplaceableDoc | undefined
  /** Whether getDocument has not handed the document to anyone else since */
  isCurrentInstance: (docId: string, doc: ReplaceableDoc) => boolean
  /** The longest document the server accepts, in characters */
  maxDocLength?: number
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
  docId: string,
  doc: ReplaceableDoc,
  options: ReplaceAllOptions
) => {
  const { query, replace, trackChangesUserId } = options
  // The editor may open the same file while this runs. Two instances of one
  // document on the socket would each take the other's acknowledgements, so
  // only send while this instance is the registered one and the editor is not
  // showing the file; once ops are buffered, getDocument hands this instance
  // to the editor instead of making another.
  const stillOurs = () =>
    options.isCurrentInstance(docId, doc) && options.getCurrentDocId() !== docId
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
    if (
      options.maxDocLength &&
      lengthAfter(content, replacements) > options.maxDocLength
    ) {
      // the server would refuse the update and disconnect the editor
      throw new ReplaceError('document would be too long')
    }
    if (replacements.length > 0) {
      if (!stillOurs()) {
        throw new ReplaceError('opened in the editor meanwhile')
      }
      const ops = toShareJsOps(content, replacements)
      if (
        trackChangesUserId != null &&
        hasTooManyTrackedChanges(
          doc.ranges?.changes ?? [],
          ops,
          trackChangesUserId
        )
      ) {
        throw new ReplaceError('too many tracked changes')
      }
      doc.setTrackChangesUserId(trackChangesUserId)
      doc.submitOp(...ops)
      doc.flush()
      await withTimeout(untilSaved(doc, pollMs), timeoutMs)
    }

    if (failure) {
      throw failure
    }

    return replacements.length
  } finally {
    doc.off('error', onError)
    // Leave unless the editor has taken this instance over meanwhile. An
    // instance that getDocument replaced is already cleaned up.
    if (stillOurs() && !doc.cm6) {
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

  const { fileFilter } = options
  const targets = fileFilter
    ? options.targets.filter(target => fileFilter(target.path))
    : options.targets

  let done = 0
  for (const { path, docId } of targets) {
    let replaced: number | null = null
    try {
      if (!docId) {
        replaced = null
      } else if (docId === options.getCurrentDocId()) {
        replaced = options.replaceInCurrentDoc(
          docId,
          options.query,
          options.replace
        )
      } else if (!options.isDocOpen(docId)) {
        // An instance that is open already belongs to the editor (being
        // opened or left): getDocument would clean it up under it, so the
        // file is reported as not changed instead.
        const doc = options.getDocument(docId)
        if (doc) {
          replaced = await replaceInClosedDoc(docId, doc, options)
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
    options.onProgress?.(done, targets.length)
  }

  return result
}
