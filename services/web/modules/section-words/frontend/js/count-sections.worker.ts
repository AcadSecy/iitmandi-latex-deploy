import './worker-window'
import { createSegmenters } from '@/features/word-count-modal/utils/segmenters'
import { countSections, type SectionCount } from './count-sections'
import { fileFinder, type ProjectTexts } from './project-texts'

export type CountRequest = {
  texts: ProjectTexts
  rootPath: string
  locale: string | undefined
}
export type CountResponse = { result?: SectionCount }

self.addEventListener('message', async (event: MessageEvent) => {
  const { texts, rootPath, locale } = event.data as CountRequest
  let response: CountResponse = {}
  try {
    response = {
      result: await countSections(
        fileFinder(texts),
        rootPath,
        createSegmenters(locale)
      ),
    }
  } catch {
    // The page tries again itself and can say what is wrong
  }
  self.postMessage(response)
})
