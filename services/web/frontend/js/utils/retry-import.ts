export const CHUNK_RETRY_DELAY_MS = 1000

const isChunkLoadError = (err: unknown): boolean =>
  !!err &&
  typeof err === 'object' &&
  ((err as { name?: unknown }).name === 'ChunkLoadError' ||
    ((err as { name?: unknown }).name === 'TypeError' &&
      /fetch|import|module/i.test(
        String((err as { message?: unknown }).message)
      )))

export function retryImport<T>(
  loader: () => Promise<T>,
  delayMs = CHUNK_RETRY_DELAY_MS
): Promise<T> {
  return loader().catch(err => {
    if (!isChunkLoadError(err)) throw err
    return new Promise<T>((resolve, reject) =>
      setTimeout(() => loader().then(resolve, reject), delayMs)
    )
  })
}
