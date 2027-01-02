export const CHUNK_RETRY_DELAY_MS = 1000
export const MAX_CHUNK_RETRIES = 6
export const ONLINE_WAIT_TIMEOUT_MS = 15_000
const PROBE_TIMEOUT_MS = 3_000
const MAX_RETRY_FACTOR = 8

export const isChunkLoadError = (err: unknown): boolean =>
  !!err &&
  typeof err === 'object' &&
  ((err as { name?: unknown }).name === 'ChunkLoadError' ||
    (err as { code?: unknown }).code === 'CSS_CHUNK_LOAD_FAILED' ||
    ((err as { name?: unknown }).name === 'TypeError' &&
      /^(failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed)/i.test(
        String((err as { message?: unknown }).message)
      )))

function waitForOnline(timeoutMs: number): Promise<void> {
  if (
    typeof navigator === 'undefined' ||
    navigator.onLine !== false ||
    typeof window === 'undefined'
  ) {
    return Promise.resolve()
  }
  return new Promise(resolve => {
    const finish = () => {
      clearTimeout(timer)
      window.removeEventListener('online', finish)
      resolve()
    }
    const timer = setTimeout(finish, timeoutMs)
    window.addEventListener('online', finish, { once: true })
  })
}

async function isMissingChunk(err: unknown): Promise<boolean> {
  const request =
    err && typeof err === 'object'
      ? (err as { request?: unknown }).request
      : undefined
  if (
    typeof request !== 'string' ||
    !request ||
    typeof fetch !== 'function' ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return false
  }
  try {
    if (typeof window !== 'undefined' && window.location) {
      if (
        new URL(request, window.location.href).origin !== window.location.origin
      ) {
        return false
      }
    } else if (!/^\/(?!\/)/.test(request)) {
      return false
    }
  } catch {
    return false
  }
  const controller =
    typeof AbortController === 'function' ? new AbortController() : undefined
  const timer = controller
    ? setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS)
    : undefined
  try {
    const res = await fetch(request, {
      method: 'HEAD',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller?.signal,
    })
    return res.status === 404 || res.status === 410
  } catch {
    return false
  } finally {
    if (timer !== undefined) clearTimeout(timer)
  }
}

export async function retryImport<T>(
  loader: () => Promise<T>,
  delayMs = CHUNK_RETRY_DELAY_MS
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await loader()
    } catch (err) {
      if (!isChunkLoadError(err) || attempt >= MAX_CHUNK_RETRIES) throw err
      if (attempt >= 1 && (await isMissingChunk(err))) throw err
      await waitForOnline(ONLINE_WAIT_TIMEOUT_MS)
      const waitMs = Math.min(
        delayMs * 2 ** attempt,
        delayMs * MAX_RETRY_FACTOR
      )
      await new Promise<void>(resolve => setTimeout(resolve, waitMs))
    }
  }
}
