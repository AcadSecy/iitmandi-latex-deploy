import { useEffect, useState } from 'react'
import type PdfSearch from '../util/pdf-search'
import type { PdfSearchOptions, PdfSearchResult } from '../util/pdf-search'

const MAX_SELECTION = 80

/** The word selected in the PDF, if it can be searched for */
function selectedText(container: HTMLElement | null) {
  const selection = window.getSelection()
  const node = selection?.anchorNode
  const text = selection?.toString().trim() ?? ''
  return node &&
    container?.contains(node) &&
    text.length <= MAX_SELECTION &&
    !text.includes('\n')
    ? text
    : ''
}

/**
 * What is typed in the search bar and what was found. The search runs while the
 * component that uses this hook is there.
 */
export default function usePdfSearch(search: PdfSearch) {
  const [options, setOptions] = useState<PdfSearchOptions>(() => ({
    ...search.options,
    query: selectedText(search.container) || search.options.query,
  }))
  const [result, setResult] = useState<PdfSearchResult>(search.result)

  // a long PDF reports after each page: show one report per frame
  useEffect(() => {
    let frame = 0
    const unsubscribe = search.onResult(() => {
      frame ||= window.requestAnimationFrame(() => {
        frame = 0
        setResult(search.result)
      })
    })
    return () => {
      unsubscribe()
      window.cancelAnimationFrame(frame)
      search.stop()
    }
  }, [search])

  // the word of the last time is marked again, without leaving the page
  const [first] = useState(options)
  useEffect(() => {
    search.search(options, { still: options === first })
  }, [first, options, search])

  return { options, setOptions, result }
}
