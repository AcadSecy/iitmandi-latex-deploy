import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLRow from '@/shared/components/ol/ol-row'
import { useTemplateGalleryContext } from '../context/template-gallery-context'
import TemplateGalleryEntry from './template-gallery-entry'
import Pagination from '@/shared/components/pagination-cep'

export default function TemplateGallery() {
  const { t } = useTranslation()
  const {
    error,
    isLoaded,
    searchText,
    sort,
    totalTemplatesCount,
    visibleTemplates,
  } = useTemplateGalleryContext()

  const templatesPerPage = 6
  const totalPages = Math.ceil(visibleTemplates.length / templatesPerPage)

  const [currentPage, setCurrentPage] = useState(1)

  useEffect(() => {
    setCurrentPage(1)
  }, [sort])

  const [lastNonSearchPage, setLastNonSearchPage] = useState(1)
  const [isSearching, setIsSearching] = useState(false)
  const hasSearch = searchText.trim().length > 0
  useEffect(() => {
    if (hasSearch) {
      if (!isSearching) {
        setLastNonSearchPage(currentPage)
        setIsSearching(true)
      }
      setCurrentPage(1)
    } else {
      if (isSearching) {
        setCurrentPage(lastNonSearchPage)
        setIsSearching(false)
      }
    }
  }, [hasSearch])

  // The buttons are under the list. A shorter page would leave the reader at the
  // bottom of it, with the first templates out of sight.
  const listRef = useRef<HTMLDivElement>(null)
  const showPage = (page: number) => {
    setCurrentPage(page)
    const list = listRef.current
    if (list && list.getBoundingClientRect().top < 0) {
      list.scrollIntoView({ block: 'start' })
    }
  }

  const startIndex = (currentPage - 1) * templatesPerPage
  const currentTemplates = visibleTemplates.slice(
    startIndex,
    startIndex + templatesPerPage
  )

  // Not while the list is loading, which would announce an empty gallery
  const nothingFound =
    isLoaded &&
    currentTemplates.length === 0 &&
    (hasSearch || totalTemplatesCount === 0)

  return (
    <div ref={listRef} style={{ scrollMarginTop: '5rem' }}>
      <OLRow className="gallery-container">
        {currentTemplates.map(p => (
          <TemplateGalleryEntry key={p.id} template={p} />
        ))}
      </OLRow>
      <div role="status">
        {error ? (
          <p className="text-center">{t('generic_something_went_wrong')}</p>
        ) : (
          nothingFound && (
            <p className="text-center">{t('no_templates_found')}</p>
          )
        )}
      </div>
      <Pagination
        currentPage={currentPage}
        totalPages={totalPages}
        onPageChange={showPage}
      />
    </div>
  )
}
