import React, { createContext, FC, useContext, useMemo, useState } from 'react'
import { normalizeFilter } from '../util/filter-tree'

type FileTreeFilterContextValue = {
  filter: string
  setFilter: (filter: string) => void
  /** The filter trimmed and in lower case; empty when not filtering */
  normalizedFilter: string
}

const FileTreeFilterContext = createContext<FileTreeFilterContextValue>({
  filter: '',
  setFilter: () => {},
  normalizedFilter: '',
})

export const FileTreeFilterProvider: FC<React.PropsWithChildren> = ({
  children,
}) => {
  const [filter, setFilter] = useState('')

  const value = useMemo(
    () => ({ filter, setFilter, normalizedFilter: normalizeFilter(filter) }),
    [filter]
  )

  return (
    <FileTreeFilterContext.Provider value={value}>
      {children}
    </FileTreeFilterContext.Provider>
  )
}

export const useFileTreeFilter = () => useContext(FileTreeFilterContext)
