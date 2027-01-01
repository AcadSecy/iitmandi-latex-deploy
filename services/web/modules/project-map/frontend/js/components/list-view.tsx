import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { DocumentMap, Kind, MapNode } from '../read-document'
import ItemButton, { type Actions } from './item-button'

/** The same as the map, as text: for screen readers, keyboards and patience */
export default function ListView({
  map,
  shownKinds,
  found,
  actions,
}: {
  map: DocumentMap
  shownKinds: ReadonlySet<Kind>
  /** what the search found, or null without a search */
  found: Set<string> | null
  actions: Actions
}) {
  const { t } = useTranslation()
  const { names } = actions
  const { parts, papers } = useMemo(() => {
    const isShown = (node: MapNode) =>
      shownKinds.has(node.kind) && (!found || found.has(node.id))
    const byChapter = new Map<string | null, MapNode[]>()
    for (const id of [null, ...map.chapters]) byChapter.set(id, [])
    for (const node of map.nodes) {
      if (node.kind === 'paper' || node.kind === 'document') continue
      if (node.id === node.chapter || !isShown(node)) continue
      byChapter.get(node.chapter)?.push(node)
    }
    return {
      parts: Array.from(byChapter, ([id, items]) => ({
        chapter: id ? map.nodes.find(node => node.id === id)! : null,
        items,
      })).filter(
        ({ chapter, items }) =>
          items.length > 0 || (chapter && (!found || found.has(chapter.id)))
      ),
      papers: map.nodes
        .filter(node => node.kind === 'paper' && isShown(node))
        .sort((a, b) => b.mentions - a.mentions),
    }
  }, [found, map, shownKinds])
  const number = new Intl.NumberFormat()

  const note = (node: MapNode) => {
    if (node.kind === 'section') {
      return t('project_map_count_words', {
        count: node.allWords,
        number: number.format(node.allWords),
      })
    }
    return node.kind === 'paper'
      ? t('project_map_cited_times', { count: node.mentions })
      : t('project_map_mentioned_times', { count: node.mentions })
  }
  const depth = (node: MapNode) => {
    let level = 0
    let above = node.parent
    while (above && above !== node.chapter && level < 4) {
      const id = above
      above = map.nodes.find(item => item.id === id)?.parent ?? null
      level++
    }
    return node.chapter ? level : 0
  }

  if (!parts.length && !papers.length) {
    return (
      <p className="project-map-nothing">{t('project_map_nothing_found')}</p>
    )
  }
  return (
    <div className="project-map-list">
      {parts.map(({ chapter, items }) => (
        <section key={chapter?.id ?? 'before'}>
          <h3>
            {chapter ? (
              <ItemButton
                node={chapter}
                actions={actions}
                note={note(chapter)}
              />
            ) : (
              t('project_map_before_first')
            )}
          </h3>
          <ul>
            {items.map(node => (
              <li
                key={node.id}
                style={{ paddingInlineStart: `${depth(node) * 18}px` }}
              >
                <ItemButton node={node} actions={actions} note={note(node)} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {papers.length > 0 && (
        <section>
          <h3>{names.plural.paper}</h3>
          <ul>
            {papers.map(node => (
              <li key={node.id}>
                <ItemButton node={node} actions={actions} note={note(node)} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
