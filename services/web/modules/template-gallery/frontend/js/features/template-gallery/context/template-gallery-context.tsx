import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { unescape } from 'lodash'
import { Template } from '../../../../../types/template'
import { GetTemplatesResponseBody, Sort } from '../types/api'
import getMeta, { Meta } from '@/utils/meta'
import useAsync from '@/shared/hooks/use-async'
import { getTemplates } from '../util/api'
import { filterTemplates } from '../util/filter-templates'
import sortTemplates from '../util/sort-templates'
import { debugConsole } from '@/utils/debugging'

export type TemplateGalleryContextValue = {
  visibleTemplates: Template[]
  totalTemplatesCount: number
  error: Error | null
  isLoaded: boolean
  sort: Sort
  setSort: React.Dispatch<React.SetStateAction<Sort>>
  searchText: string
  setSearchText: React.Dispatch<React.SetStateAction<string>>
}

export const TemplateGalleryContext = createContext<
  TemplateGalleryContextValue | undefined
>(undefined)

type TemplateGalleryProviderProps = {
  children: ReactNode
}

export function TemplateGalleryProvider({
  children,
}: TemplateGalleryProviderProps) {
  const [loadedTemplates, setLoadedTemplates] = useState<Template[]>([])
  const [visibleTemplates, setVisibleTemplates] = useState<Template[]>([])
  const [totalTemplatesCount, setTotalTemplatesCount] = useState<number>(0)
  const [isLoaded, setIsLoaded] = useState(false)
  const [sort, setSort] = useState<Sort>({
    by: 'lastUpdated',
    order: 'desc',
  })
  const prevSortRef = useRef<Sort>(sort)

  const [searchText, setSearchText] = useState('')

  const { error, runAsync } = useAsync<GetTemplatesResponseBody>()

  // Not in the shared list of meta tags
  const category = String(getMeta('ol-templateCategory' as keyof Meta) || 'all')

  useEffect(() => {
    runAsync(getTemplates(sort, category))
      .then(data => {
        setLoadedTemplates(data.templates)
        setTotalTemplatesCount(data.totalSize)
        setIsLoaded(true)
      })
      .catch(debugConsole.error)
      .finally(() => {})
  }, [runAsync])

  useEffect(() => {
    let filteredTemplates = [...loadedTemplates]

<<<<<<< HEAD
    const exposedSettings = getMeta('ol-ExposedSettings')
    const templateLinks = Array.isArray(exposedSettings?.templateLinks)
      ? exposedSettings.templateLinks
      : []
    filteredTemplates = filterTemplates(
      filteredTemplates,
      searchText,
      templateLinks
    )
=======
    const words = searchText.trim().toLowerCase()
    if (words.length) {
      filteredTemplates = filteredTemplates.filter(
        template =>
          template.name.toLowerCase().includes(words) ||
          // The description is HTML without tags: "R&amp;D" is R&D
          unescape(template.description).toLowerCase().includes(words)
      )
    }
>>>>>>> public/f/template-gallery-search

    if (prevSortRef.current !== sort) {
      filteredTemplates = sortTemplates(filteredTemplates, sort)
      const loadedTemplatesSorted = sortTemplates(loadedTemplates, sort)
      setLoadedTemplates(loadedTemplatesSorted)
    }
    setVisibleTemplates(filteredTemplates)
  }, [loadedTemplates, searchText, sort])

  useEffect(() => {
    prevSortRef.current = sort
  }, [sort])

  const value = useMemo<TemplateGalleryContextValue>(
    () => ({
      error,
      isLoaded,
      searchText,
      setSearchText,
      setSort,
      sort,
      totalTemplatesCount,
      visibleTemplates,
    }),
    [
      error,
      isLoaded,
      searchText,
      setSearchText,
      setSort,
      sort,
      totalTemplatesCount,
      visibleTemplates,
    ]
  )

  return (
    <TemplateGalleryContext.Provider value={value}>
      {children}
    </TemplateGalleryContext.Provider>
  )
}

export function useTemplateGalleryContext() {
  const context = useContext(TemplateGalleryContext)
  if (!context) {
    throw new Error(
      'TemplateGalleryContext is only available inside TemplateGalleryProvider'
    )
  }
  return context
}
