import { v4 as uuid } from 'uuid'
import getMeta from '../../../utils/meta'
import {
  deleteJSON,
  getJSON,
  postJSON,
} from '../../../infrastructure/fetch-json'
import { debounce, DebouncedFunc } from 'lodash'
import { EDITOR_SESSION_ID, trackPdfDownload } from './metrics'
import { enablePdfCaching } from './pdf-caching-flags'
import { debugConsole } from '@/utils/debugging'
import { signalWithTimeout } from '@/utils/abort-signal'
import { Dispatch, SetStateAction } from 'react'
import { OpenDocuments } from '@/features/ide-react/editor/open-documents'
import { CompileOptions, CompileResponseData } from '@ol-types/compile'
import { DeliveryLatencies } from './types'
import { RootDocInfo } from '@/shared/hooks/use-root-doc'

const AUTO_COMPILE_MAX_WAIT = 5000
// We add a 2 second debounce to sending user changes to server if they aren't
// collaborating with anyone. This needs to be higher than SINGLE_USER_FLUSH_DELAY, and allow for
// client to server latency, otherwise we compile before the op reaches the server
// and then again on ack.
const AUTO_COMPILE_DEBOUNCE = 2500

// If there is a pending op, wait for it to be saved before compiling
const PENDING_OP_MAX_WAIT = 10000

// A stopped compile still answers, with the pages typeset so far: the engines
// get 10 seconds to finish the PDF. When no answer comes (the connection was
// lost, or the stop came before the compile had begun), stop waiting for it.
const STOP_MAX_WAIT = 30000

const searchParams = new URLSearchParams(window.location.search)

export default class DocumentCompiler {
  // the compile that is running, until its answer has arrived
  current: {
    controller: AbortController
    id: string
    sent: boolean
    stopTimer?: ReturnType<typeof setTimeout>
    stopRequest?: Promise<unknown>
  } | null
  projectId: string
  setChangedAt: Dispatch<SetStateAction<number>>
  setCompiling: Dispatch<SetStateAction<boolean>>
  setData: Dispatch<SetStateAction<CompileResponseData | undefined>>
  setFirstRenderDone: Dispatch<SetStateAction<() => void>>
  setDeliveryLatencies: Dispatch<SetStateAction<DeliveryLatencies>>
  setError: Dispatch<SetStateAction<string | undefined>>
  cleanupCompileResult: () => void
  signal: AbortSignal
  openDocs: OpenDocuments
  clsiServerId: string | null
  error: Error | undefined
  timer: number
  defaultOptions: CompileOptions
  debouncedAutoCompile: DebouncedFunc<() => void>
  getRootDocInfo: () => RootDocInfo

  constructor({
    projectId,
    setChangedAt,
    setCompiling,
    setData,
    setFirstRenderDone,
    setDeliveryLatencies,
    setError,
    cleanupCompileResult,
    signal,
    openDocs,
    getRootDocInfo,
  }: {
    projectId: string
    setChangedAt: Dispatch<SetStateAction<number>>
    setCompiling: Dispatch<SetStateAction<boolean>>
    setData: Dispatch<SetStateAction<CompileResponseData | undefined>>
    setFirstRenderDone: Dispatch<SetStateAction<() => void>>
    setDeliveryLatencies: Dispatch<SetStateAction<DeliveryLatencies>>
    setError: Dispatch<SetStateAction<string | undefined>>
    cleanupCompileResult: () => void
    signal: AbortSignal
    openDocs: OpenDocuments
    getRootDocInfo: () => RootDocInfo
  }) {
    this.current = null
    this.projectId = projectId
    this.setChangedAt = setChangedAt
    this.setCompiling = setCompiling
    this.setData = setData
    this.setFirstRenderDone = setFirstRenderDone
    this.setDeliveryLatencies = setDeliveryLatencies
    this.setError = setError
    this.cleanupCompileResult = cleanupCompileResult
    this.signal = signal
    this.openDocs = openDocs
    this.getRootDocInfo = getRootDocInfo

    this.clsiServerId = null
    this.error = undefined
    this.timer = 0
    this.defaultOptions = {
      draft: false,
      includeOnly: '',
      png2pdf: false,
      stopOnFirstError: false,
    }

    this.debouncedAutoCompile = debounce(
      () => {
        this.compile({ isAutoCompileOnChange: true })
      },
      AUTO_COMPILE_DEBOUNCE,
      {
        maxWait: AUTO_COMPILE_MAX_WAIT,
      }
    )
  }

  // The main "compile" function.
  // Call this directly to run a compile now, otherwise call debouncedAutoCompile.
  async compile(options: CompileOptions = {}) {
    options = { ...this.defaultOptions, ...options }

    if (options.isAutoCompileOnLoad && getMeta('ol-preventCompileOnLoad')) {
      return
    }

    // set "compiling" to true (in the React component's state), and return if it was already true
    const wasCompiling = this.current !== null
    this.setCompiling(true)

    if (wasCompiling) {
      if (options.isAutoCompileOnChange) {
        this.debouncedAutoCompile()
      } else if (!options.isAutoCompileOnLoad) {
        // If the compile in flight is an auto-compile waiting in the server's
        // compile queue, give it the priority of a requested compile.
        this.promoteQueuedCompile()
      }
      return
    }

    const current: NonNullable<DocumentCompiler['current']> = {
      controller: new AbortController(),
      id: uuid(),
      sent: false,
    }
    this.current = current

    try {
      const signal = AbortSignal.any([this.signal, current.controller.signal])

      await this.openDocs.awaitBufferedOps(
        signalWithTimeout(signal, PENDING_OP_MAX_WAIT)
      )

      if (current.controller.signal.aborted) {
        return // stopped before the compile was requested
      }
      current.sent = true

      // reset values
      this.setChangedAt(0) // TODO: wait for doc:saved?

      const params = this.buildCompileParams(options)
      params.set('compileId', current.id)

      const t0 = performance.now()

      const { rootDocId, rootResourcePath } = this.getRootDocInfo()

      const body = {
        rootDoc_id: rootDocId,
        rootResourcePath,
        draft: options.draft,
        includeOnly: options.includeOnly || undefined,
        png2pdf: options.png2pdf,
        check: 'silent', // NOTE: 'error' and 'validate' are possible, but unused
        // use incremental compile for all users but revert to a full compile
        // if there was previously a server error
        incrementalCompilesEnabled: !this.error,
        stopOnFirstError: options.stopOnFirstError,
        editorId: EDITOR_SESSION_ID,
      }

      const data: CompileResponseData = await postJSON(
        `/project/${this.projectId}/compile?${params}`,
        { body, signal, swallowAbortError: false }
      )

      const compileTimeClientE2E = Math.ceil(performance.now() - t0)
      const { deliveryLatencies, firstRenderDone } = trackPdfDownload(
        data,
        compileTimeClientE2E,
        t0
      )
      this.setDeliveryLatencies(() => deliveryLatencies)
      this.setFirstRenderDone(() => firstRenderDone)

      // unset the error before it's set again later, so that components are recreated and events are tracked
      this.setError(undefined)

      data.options = {
        ...options,
        // the server compiles the whole document if the chapter is gone
        includeOnly: data.includeOnly,
        rootResourcePath,
      }
      data.rootDocId = rootDocId
      if (data.clsiServerId) {
        this.clsiServerId = data.clsiServerId
      }
      this.setData(data)
    } catch (error: any) {
      if (this.signal.aborted) {
        return // the editor was closed
      }
      if (current.controller.signal.aborted) {
        this.setError('terminated')
        return
      }
      debugConsole.error(error)
      const status = error.info?.statusCode
      const isTemporarilyUnavailable =
        status === 502 || status === 503 || status === 504
      if (!isTemporarilyUnavailable) {
        this.cleanupCompileResult()
      }
      this.setError(
        status === 429
          ? 'rate-limited'
          : isTemporarilyUnavailable
            ? 'clsi-unavailable'
            : status === 401 || (status === 403 && (await sessionEnded()))
              ? 'session-expired'
              : 'error'
      )
    } finally {
      if (current.stopTimer !== undefined) {
        clearTimeout(current.stopTimer)
        current.stopTimer = undefined
      }
      this.current = null
      this.setCompiling(false)
    }
  }

  // build the query parameters added to post-compile requests
  buildPostCompileParams() {
    const params = new URLSearchParams()

    // the id of the CLSI server that processed the previous compile request
    if (this.clsiServerId) {
      params.set('clsiserverid', this.clsiServerId)
    }

    return params
  }

  // build the query parameters for the compile request
  buildCompileParams(options: CompileOptions) {
    const params = new URLSearchParams()

    // note: no clsiserverid query param is set on "compile" requests,
    // as this is added in the backend by the web api

    // tell the server whether this is an automatic or manual compile request
    if (options.isAutoCompileOnLoad || options.isAutoCompileOnChange) {
      params.set('auto_compile', 'true')
    }

    // use the feature flag to enable PDF caching
    if (enablePdfCaching) {
      params.set('enable_pdf_caching', 'true')
    }

    // use the feature flag to enable "file line errors"
    if (searchParams.get('file_line_errors') === 'true') {
      params.set('file_line_errors', 'true')
    }

    return params
  }

  promoteQueuedCompile() {
    postJSON(`/project/${this.projectId}/compile/queue/promote`, {
      signal: this.signal,
    }).catch(error => {
      debugConsole.error(error)
    })
  }

  // send a request to stop the current compile
  stopCompile() {
    const current = this.current
    if (!current) return
    if (current.stopRequest) return current.stopRequest
    if (!current.sent) {
      current.controller.abort()
      return
    }

    current.stopTimer = setTimeout(
      () => current.controller.abort(),
      STOP_MAX_WAIT
    )
    const params = this.buildPostCompileParams()
    params.set('compileId', current.id)

    const stopRequest = postJSON(
      `/project/${this.projectId}/compile/stop?${params}`,
      { signal: this.signal }
    )
      .catch(error => {
        if (error.info?.statusCode === 404) {
          current.controller.abort()
          return
        }
        debugConsole.error(error)
        if (this.current === current) {
          this.setError('error')
        }
      })
      .finally(() => {
        // compile() does this once the answer to the stopped compile arrives,
        // so that a new compile does not start, and end, in between
        if (!this.current) {
          this.setCompiling(false)
        }
      })
    current.stopRequest = stopRequest
    return stopRequest
  }

  // send a request to clear the cache; resolves with whether it was cleared
  async clearCache() {
    const params = this.buildPostCompileParams()

    try {
      await deleteJSON(`/project/${this.projectId}/output?${params}`, {
        signal: this.signal,
      })
      return true
    } catch (error) {
      debugConsole.error(error)
      this.setError('clear-cache')
      return false
    }
  }

  setOption<Key extends keyof CompileOptions>(
    option: Key,
    value: CompileOptions[Key]
  ) {
    this.defaultOptions[option] = value
  }
}

// A 401 means the session has ended. A lost session usually fails the CSRF
// check first, so the compile request gets 403; a proxy can also answer 403,
// so ask whether the user is still logged in.
async function sessionEnded() {
  try {
    await getJSON('/user/personal_info')
    return false
  } catch (error: any) {
    return error.info?.statusCode === 401
  }
}
