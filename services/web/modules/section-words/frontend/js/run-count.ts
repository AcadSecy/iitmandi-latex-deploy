import { createSegmenters } from '@/features/word-count-modal/utils/segmenters'
import { debugConsole } from '@/utils/debugging'
import { countSections, type SectionCount } from './count-sections'
import type { CountRequest, CountResponse } from './count-sections.worker'
import { fileFinder } from './project-texts'

const nextTask = () => new Promise<void>(resolve => setTimeout(resolve))

function countInWorker(
  worker: Worker,
  request: CountRequest,
  signal: AbortSignal
) {
  return new Promise<SectionCount | null>(resolve => {
    const finish = (result: SectionCount | null) => {
      worker.terminate()
      resolve(result)
    }
    worker.addEventListener('message', event =>
      finish((event.data as CountResponse).result ?? null)
    )
    worker.addEventListener('error', () => finish(null))
    signal.addEventListener('abort', () => finish(null))
    worker.postMessage(request)
  })
}

/** Counts beside the page, so that a large project does not stop it */
export async function runCount(
  request: CountRequest,
  signal: AbortSignal
): Promise<SectionCount> {
  let result: SectionCount | null = null
  if (typeof Worker === 'function') {
    try {
      const { createCountWorker } = await import('./count-worker')
      result = await countInWorker(createCountWorker(), request, signal)
    } catch (error) {
      debugConsole.warn(error)
    }
  }
  if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
  return (
    result ??
    (await countSections(
      fileFinder(request.texts),
      request.rootPath,
      createSegmenters(request.locale),
      nextTask
    ))
  )
}
