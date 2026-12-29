import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { defaultRangeExtractor, useVirtualizer } from '@tanstack/react-virtual'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLButton from '@/shared/components/ol/ol-button'
import OLRow from '@/shared/components/ol/ol-row'
import OLCol from '@/shared/components/ol/ol-col'
import OLTag from '@/shared/components/ol/ol-tag'
import MaterialIcon from '@/shared/components/material-icon'
import Notification from '@/shared/components/notification'
import { useReferencesContext } from '@/features/ide-react/context/references-context'
import { useTranslation } from 'react-i18next'
import {
  fold,
  type ReferenceHit,
} from '../reference-index/advanced-reference-index'

type FocusArea = 'search' | 'list' | 'footer'

// The folded text, and for each of its characters the position in `text` it
// came from, so a match in the folded text marks the original letters
function foldWithPositions(text: string): [string, number[]] {
  let folded = ''
  const positions: number[] = []
  for (let i = 0; i < text.length; i++) {
    const letter = fold(text[i])
    folded += letter
    for (let j = 0; j < letter.length; j++) positions.push(i)
  }
  return [folded, positions]
}

export function highlight(text: string, tokens: string[]) {
  if (!text || tokens.length === 0) return text

  const parts: React.ReactNode[] = [text]
  let globalIndex = 0

  tokens.forEach(token => {
    const next: React.ReactNode[] = []
    parts.forEach(part => {
      if (typeof part !== 'string') {
        next.push(part)
        return
      }

      // search ignores accents, so "muller" marks "Müller"
      const [folded, positions] = foldWithPositions(part)
      const t = fold(token)
      let start = 0
      let last = 0
      let idx

      while (t && (idx = folded.indexOf(t, start)) !== -1) {
        const from = Math.max(positions[idx], last)
        let to = positions[idx + t.length - 1] + 1
        // keep accent marks stored as separate characters with their letter
        while (to < part.length && /[̀-ͯ]/.test(part[to])) to++
        if (from > last) next.push(part.slice(last, from))
        next.push(
          <span
            key={`${idx}-${token}-${globalIndex++}`}
            className="found-token"
          >
            {part.slice(from, to)}
          </span>
        )
        start = idx + t.length
        last = to
      }

      if (last < part.length) next.push(part.slice(last))
    })
    parts.splice(0, parts.length, ...next)
  })

  return parts
}

export default function ReferencePickerModal({
  show,
  onClose,
  onApply,
  initialKeys,
}: {
  show: boolean
  onClose: () => void
  onApply: (selectedKeys: string[]) => void
  initialKeys: string[]
}) {
  const { t } = useTranslation()
  const { referenceKeys, searchLocalReferences } = useReferencesContext()

  const [query, setQuery] = useState('')
  const [selectedKeys, setSelectedKeys] = useState<string[]>([])
  const [results, setResults] = useState<ReferenceHit[]>([])
  const [searching, setSearching] = useState(true)
  const [incomplete, setIncomplete] = useState(false)
  const [knownKeys, setKnownKeys] = useState<Set<string>>(() => new Set())

  const requestIdRef = useRef(0)
  const searchFnRef = useRef(searchLocalReferences)

  useEffect(() => {
    searchFnRef.current = searchLocalReferences
  }, [searchLocalReferences])

  const tokens = useMemo(
    () => query.toLowerCase().trim().split(/\s+/).filter(Boolean),
    [query]
  )

  useEffect(() => {
    if (!show) return

    let closed = false
    setQuery('')
    // At once, not with the results: with no key selected, Replace would remove
    // the citation it was opened on
    setSelectedKeys([...initialKeys])
    setResults([])
    setSearching(true)

    const requestId = ++requestIdRef.current

    const perform = async () => {
      const r = await searchFnRef.current('')

      if (closed) return

      setKnownKeys(new Set(r.hits.map(h => h._source.EntryKey)))
      setIncomplete(Boolean(r.incomplete))
      // clearing an earlier search starts a request of its own, below
      if (requestId === requestIdRef.current) {
        setResults(r.hits)
        setSearching(false)
      }
    }

    perform()

    return () => {
      closed = true
    }
  }, [show, initialKeys])

  useEffect(() => {
    if (!show) return

    setSearching(true)
    const requestId = ++requestIdRef.current

    const perform = async () => {
      const r = await searchFnRef.current(query.trim() || '')

      if (requestId !== requestIdRef.current) return

      setIncomplete(Boolean(r.incomplete))
      setResults(r.hits)
      setSearching(false)
    }

    perform()
  }, [show, query, referenceKeys])

  const filteredKeys = results.map(r => r._source.EntryKey)

  const [focusArea, setFocusArea] = useState<FocusArea>('search')
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null)
  const searchRef = useRef<HTMLInputElement | null>(null)
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null)
  const insertButtonRef = useRef<HTMLButtonElement | null>(null)

  // Only the rows in view are rendered, so a large .bib file stays quick
  const [scrollElement, setScrollElement] = useState<HTMLElement | null>(null)
  const virtualizer = useVirtualizer({
    count: results.length,
    getScrollElement: () => scrollElement,
    estimateSize: () => 64,
    overscan: 10,
    getItemKey: useCallback(
      (index: number) => results[index]._source.EntryKey,
      [results]
    ),
    // The focused row stays rendered when scrolled away, so it keeps the focus
    rangeExtractor: range => {
      const indexes = defaultRangeExtractor(range)
      return focusedIndex === null ||
        focusedIndex >= range.count ||
        indexes.includes(focusedIndex)
        ? indexes
        : [...indexes, focusedIndex].sort((a, b) => a - b)
    },
  })

  const scrollToReference = useCallback(
    (key: string) => {
      const index = results.findIndex(r => r._source.EntryKey === key)

      if (index === -1) return

      virtualizer.scrollToIndex(index)

      setFocusArea('list')
      setFocusedIndex(index)
    },
    [results, virtualizer]
  )

  const removeOne = useCallback((key: string) => {
    setSelectedKeys(prev => {
      const index = prev.indexOf(key)
      if (index === -1) return prev
      return [...prev.slice(0, index), ...prev.slice(index + 1)]
    })
  }, [])

  const addOne = useCallback((key: string) => {
    setSelectedKeys(prev => [...prev, key])
  }, [])

  const toggleKey = useCallback((key: string) => {
    setSelectedKeys(prev => {
      const index = prev.indexOf(key)
      if (index !== -1) {
        // remove one occurrence
        return [...prev.slice(0, index), ...prev.slice(index + 1)]
      }
      return [...prev, key]
    })
  }, [])

  const handleApply = useCallback(() => {
    onApply(selectedKeys)
    onClose()
  }, [selectedKeys, onApply, onClose])

  useEffect(() => {
    if (show) {
      setTimeout(() => searchRef.current?.focus(), 0)
      setFocusArea('search')
      setFocusedIndex(null)
    }
  }, [show])

  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (focusArea === 'search') {
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          setFocusArea('list')
          setFocusedIndex(0)
        }
      } else if (focusArea === 'list') {
        if (event.key === 'ArrowDown') {
          event.preventDefault()
          setFocusedIndex(prev =>
            prev == null
              ? 0
              : Math.max(0, Math.min(filteredKeys.length - 1, prev + 1))
          )
        } else if (event.key === 'ArrowUp') {
          event.preventDefault()
          setFocusedIndex(prev => (prev == null ? 0 : Math.max(0, prev - 1)))
        } else if (event.key === ' ') {
          event.preventDefault()
          if (focusedIndex !== null) {
            const k = filteredKeys[focusedIndex]
            if (k) toggleKey(k)
          }
        } else if (event.key === 'Enter') {
          event.preventDefault()
          const focusedKey =
            focusedIndex === null ? undefined : filteredKeys[focusedIndex]
          // Nothing ticked yet: Enter takes the highlighted reference. When every
          // key of an existing citation was unticked, Enter applies that.
          if (
            initialKeys.length === 0 &&
            selectedKeys.length === 0 &&
            focusedKey
          ) {
            onApply([focusedKey])
            onClose()
          } else {
            handleApply()
          }
        }
      }

      if (event.key === 'Tab') {
        const isShift = event.shiftKey
        event.preventDefault()
        event.stopPropagation()

        if (!isShift) {
          if (focusArea === 'search') {
            setFocusArea('list')
            setFocusedIndex(0)
            return
          }
          if (focusArea === 'list') {
            setFocusArea('footer')
            setFocusedIndex(null)
            cancelButtonRef.current?.focus()
            return
          }
          if (focusArea === 'footer') {
            if (document.activeElement === cancelButtonRef.current) {
              insertButtonRef.current?.focus()
              return
            } else {
              setFocusArea('search')
              setFocusedIndex(null)
              searchRef.current?.focus()
              return
            }
          }
        }

        if (isShift) {
          if (focusArea === 'search') {
            setFocusArea('footer')
            setFocusedIndex(null)
            insertButtonRef.current?.focus()
            return
          }
          if (focusArea === 'list') {
            setFocusArea('search')
            setFocusedIndex(null)
            searchRef.current?.focus()
            return
          }
          if (focusArea === 'footer') {
            if (document.activeElement === insertButtonRef.current) {
              cancelButtonRef.current?.focus()
              return
            } else {
              setFocusArea('list')
              setFocusedIndex(prev => prev ?? 0)
              return
            }
          }
        }
      }
    },
    [
      focusArea,
      filteredKeys,
      focusedIndex,
      toggleKey,
      handleApply,
      initialKeys,
      selectedKeys,
      onApply,
      onClose,
    ]
  )

  useEffect(() => {
    if (focusArea === 'list' && focusedIndex !== null) {
      const el = document.getElementById(
        `reference-picker-item-${focusedIndex}`
      )
      if (el) el.focus()
    }
  }, [focusArea, focusedIndex])

  return (
    <OLModal
      show={show}
      onHide={onClose}
      size="lg"
      themed
      returnFocusOnDeactivate={false}
      initialFocus={() => searchRef.current ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('references_picker_title')}</OLModalTitle>
      </OLModalHeader>
      <div onKeyDown={onKeyDown}>
        <OLModalBody className="references-search-modal">
          <div className="container-fluid">
            <OLRow>
              <OLFormGroup>
                <OLFormControl
                  name="search"
                  aria-label={t('search_references')}
                  type="search"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder={t('search_references')}
                  prepend={<MaterialIcon type="search" />}
                  ref={searchRef}
                />
              </OLFormGroup>
            </OLRow>

            {selectedKeys.length > 0 && (
              <OLRow>
                <div className="selected-key-tags">
                  {selectedKeys.map((key, idx) => (
                    <span
                      key={`${key}-${idx}`}
                      className={
                        knownKeys.has(key)
                          ? 'existing-key-tag'
                          : 'nonexistent-key-tag'
                      }
                    >
                      <OLTag
                        contentProps={{ onClick: () => scrollToReference(key) }}
                        closeBtnProps={{ onClick: () => removeOne(key) }}
                      >
                        {key}
                      </OLTag>
                    </span>
                  ))}
                </div>
              </OLRow>
            )}

            {incomplete && (
              <Notification
                type="warning"
                ariaLive="polite"
                className="mb-2"
                content={t('references_picker_incomplete')}
              />
            )}

            {results.length === 0 && (
              <p role="status">
                {searching
                  ? t('loading_references')
                  : t(
                      query.trim()
                        ? 'no_references_found'
                        : 'references_picker_no_entries'
                    )}
              </p>
            )}

            <OLRow className="search-results">
              <div
                className="col-md-12 search-results-scroll-container"
                ref={setScrollElement}
              >
                <ul
                  className="list-unstyled position-relative"
                  style={{ height: virtualizer.getTotalSize() }}
                >
                  {virtualizer.getVirtualItems().map(({ index, start }) => {
                    const hit = results[index]
                    const key = hit._source.EntryKey
                    const fields = hit._source.Fields ?? {}
                    const { title = '', author = '', year = '' } = fields
                    const journal =
                      fields.journal ||
                      fields.booktitle ||
                      fields.publisher ||
                      ''

                    return (
                      <li
                        key={key}
                        id={`reference-picker-item-${index}`}
                        ref={virtualizer.measureElement}
                        data-index={index}
                        aria-setsize={results.length}
                        aria-posinset={index + 1}
                        style={{ transform: `translateY(${start}px)` }}
                        tabIndex={-1}
                        onClick={() => {
                          setFocusArea('list')
                          setFocusedIndex(index)
                          toggleKey(key)
                        }}
                        className={`search-result-hit position-absolute top-0 w-100 ${
                          focusedIndex === index ? 'focused' : ''
                        } ${selectedKeys.includes(key) ? 'selected-search-result-hit' : ''}`}
                      >
                        <OLRow>
                          <OLCol md={12}>
                            <span className="hit-title">
                              {highlight(title, tokens)}
                            </span>
                            <span className="float-end">
                              {highlight(key, tokens)}
                            </span>
                          </OLCol>
                        </OLRow>

                        <OLRow>
                          <OLCol md={12}>
                            {[
                              highlight(author, tokens),
                              highlight(journal, tokens),
                              highlight(year, tokens),
                            ]
                              .filter(Boolean)
                              .reduce<React.ReactNode[]>(
                                (acc, val, i) =>
                                  i === 0
                                    ? [val]
                                    : acc.concat('\u00A0—\u00A0', val),
                                []
                              )}
                          </OLCol>
                        </OLRow>

                        {hit.files && (
                          <OLRow>
                            <OLCol md={12} className="duplicate-key-warning">
                              <MaterialIcon type="warning" />{' '}
                              {new Set(hit.files).size > 1
                                ? t('reference_key_in_several_files', {
                                    files: [...new Set(hit.files)].join(', '),
                                    shown: hit.files[0],
                                  })
                                : t('bibtex_duplicates_keys')}
                              {hit.copies?.slice(1).map((copy, i) => (
                                <div key={i}>
                                  {t('reference_copy_in_file', {
                                    file: hit.files?.[i + 1],
                                    details:
                                      [
                                        copy.Fields?.title,
                                        copy.Fields?.author,
                                        copy.Fields?.year,
                                      ]
                                        .filter(Boolean)
                                        .join(' — ') || copy.EntryKey,
                                  })}
                                </div>
                              ))}
                            </OLCol>
                          </OLRow>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            </OLRow>
          </div>
        </OLModalBody>

        <OLModalFooter>
          <OLButton variant="secondary" onClick={onClose} ref={cancelButtonRef}>
            {t('cancel')}
          </OLButton>
          <OLButton
            variant="primary"
            onClick={handleApply}
            ref={insertButtonRef}
          >
            {initialKeys.length ? t('search_replace') : t('insert')}
          </OLButton>
        </OLModalFooter>
      </div>
    </OLModal>
  )
}
