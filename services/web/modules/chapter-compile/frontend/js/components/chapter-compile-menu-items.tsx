import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  OLDropdownDivider,
  OLDropdownHeader,
  OLDropdownItem,
} from '@/shared/components/ol/ol-dropdown-menu'
import { useDetachCompileContext as useCompileContext } from '@/shared/context/detach-compile-context'
import { useProjectContext } from '@/shared/context/project-context'
import { getJSON } from '@/infrastructure/fetch-json'
import { debugConsole } from '@/utils/debugging'
import { useRootDoc } from '@/shared/hooks/use-root-doc'
import { chaptersUrl, useChapterChoice } from '../chapter-choice'

// "Compile one chapter" in the recompile menu: the whole document, or one of
// the chapters the main file loads with \include
function ChapterCompileMenuItems() {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { compiling, startCompile } = useCompileContext()
  const [chapter, setChapter] = useChapterChoice()
  const [chapters, setChapters] = useState<string[]>([])
  const getRootDoc = useRootDoc()

  // The menu mounts when first opened; after that, refresh the list after
  // each compile so new or renamed chapters show up, and when the compiled
  // root changes, so the list belongs to it. Opening a file that is not a
  // root keeps the same root, so it fetches nothing.
  const fetchedRoot = useRef<string | null>()
  useEffect(() => {
    if (compiling) {
      fetchedRoot.current = undefined
      return
    }
    const { rootDocId } = getRootDoc()
    if (rootDocId === fetchedRoot.current) return
    fetchedRoot.current = rootDocId
    getJSON(chaptersUrl(projectId, rootDocId))
      .then(data => {
        // a later compile or root change makes this answer stale
        if (fetchedRoot.current === rootDocId) setChapters(data.chapters)
      })
      .catch(debugConsole.error)
  }, [projectId, compiling, getRootDoc])

  // forget a chapter that is gone; the server compiles everything for it
  useEffect(() => {
    if (chapter && chapters.length > 0 && !chapters.includes(chapter)) {
      setChapter('')
    }
  }, [chapter, chapters, setChapter])

  if (chapters.length === 0) {
    return null
  }

  const choose = (value: string) => {
    setChapter(value)
    startCompile({ includeOnly: value })
  }

  return (
    <>
      <OLDropdownDivider />
      <OLDropdownHeader>{t('compile_one_chapter')}</OLDropdownHeader>
      <li role="none">
        <OLDropdownItem
          as="button"
          onClick={() => choose('')}
          disabled={compiling}
          trailingIcon={!chapter ? 'check' : null}
        >
          {t('whole_document')}
        </OLDropdownItem>
      </li>
      {chapters.map(name => (
        <li role="none" key={name} className="text-break">
          <OLDropdownItem
            as="button"
            onClick={() => choose(name)}
            disabled={compiling}
            trailingIcon={chapter === name ? 'check' : null}
          >
            {name}
          </OLDropdownItem>
        </li>
      ))}
    </>
  )
}

export default ChapterCompileMenuItems
