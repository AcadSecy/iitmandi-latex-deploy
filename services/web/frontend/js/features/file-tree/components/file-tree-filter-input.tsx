import React, { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import { useFileTreeFilter } from '../contexts/file-tree-filter'

/** Narrows the file tree to the files whose names contain what is typed. */
function FileTreeFilterInput() {
  const { t } = useTranslation()
  const { filter, setFilter } = useFileTreeFilter()

  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Escape' && filter) {
        event.stopPropagation()
        setFilter('')
      }
    },
    [filter, setFilter]
  )

  return (
    <div className="file-tree-filter">
      <MaterialIcon type="search" className="file-tree-filter-icon" />
      <input
        type="search"
        className="form-control form-control-sm"
        value={filter}
        onChange={event => setFilter(event.target.value)}
        onKeyDown={handleKeyDown}
        placeholder={t('file_tree_filter_placeholder')}
        aria-label={t('file_tree_filter_placeholder')}
        spellCheck={false}
        autoComplete="off"
        data-testid="file-tree-filter"
      />
    </div>
  )
}

export default FileTreeFilterInput
