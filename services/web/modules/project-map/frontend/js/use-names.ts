import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import type { DocumentMap, Kind, MapNode } from './read-document'
import type { GraphNode, ItemKind } from './map-graph'
import { shorten } from './map-drawing'

export type Names = ReturnType<typeof useNames>

/** How the items of the map are called everywhere in the dialog */
export function useNames() {
  const { t } = useTranslation()
  return useMemo(() => {
    const plural: Record<ItemKind, string> = {
      section: t('project_map_sections'),
      figure: t('project_map_figures'),
      table: t('project_map_tables'),
      equation: t('project_map_equations'),
      theorem: t('project_map_theorems'),
      listing: t('project_map_listings'),
      paper: t('project_map_papers'),
    }
    const single: Record<Kind, string> = {
      document: t('project_map_document'),
      section: t('project_map_section'),
      figure: t('project_map_figure'),
      table: t('project_map_table'),
      equation: t('project_map_equation'),
      theorem: t('project_map_theorem'),
      listing: t('project_map_listing'),
      paper: t('project_map_paper'),
    }
    const kindOf = (node: MapNode) => {
      if (node.kindName) return node.kindName
      if (node.level === 0) return t('project_map_part')
      if (node.level === 1) return t('project_map_chapter')
      return single[node.kind]
    }
    /** "Figure 3.1", "3.2 Results", "Rao et al. 2021" */
    const short = (node: MapNode) => {
      switch (node.kind) {
        case 'document':
          return node.title || single.document
        case 'section':
          return (
            [node.number, node.title].filter(Boolean).join(' ') ||
            t('project_map_no_title')
          )
        case 'paper':
          return node.authors
            ? [node.authors, node.year].filter(Boolean).join(' ')
            : node.labels[0]
        case 'equation':
          return node.labels[0] ?? single.equation
        default:
          return [kindOf(node), node.number].filter(Boolean).join(' ')
      }
    }
    const detail = (node: MapNode) => {
      if (node.kind === 'section' || node.kind === 'document') return ''
      if (node.kind === 'equation') return ''
      if (node.kind === 'paper' && !node.authors) return ''
      return node.title
    }
    const long = (node: MapNode) =>
      [short(node), detail(node)].filter(Boolean).join(': ')
    const group = (node: GraphNode) =>
      t('project_map_group', {
        count: node.members.length,
        kind: plural[node.kind as ItemKind],
      })
    const inMap = (node: GraphNode, isLong: boolean) => {
      if (!node.node) return group(node)
      return isLong ? long(node.node) : short(node.node)
    }
    /** what an equation without a readable name can be told by */
    const line = (node: MapNode) =>
      node.place
        ? t('project_map_place', {
            path: node.place.path,
            line: node.place.line,
            interpolation: { escapeValue: false },
          })
        : ''
    const summary = (map: DocumentMap) => {
      const count = (kind: Kind) =>
        map.nodes.filter(node => node.kind === kind).length
      const number = new Intl.NumberFormat()
      return [
        t('project_map_count_words', {
          count: map.nodes[0].allWords,
          number: number.format(map.nodes[0].allWords),
        }),
        ...(
          [
            ['figure', 'project_map_count_figures'],
            ['table', 'project_map_count_tables'],
            ['equation', 'project_map_count_equations'],
            ['paper', 'project_map_count_papers'],
          ] as const
        )
          .map(([kind, key]) => [count(kind), key] as const)
          .filter(([n]) => n > 0)
          .map(([n, key]) => {
            switch (key) {
              case 'project_map_count_figures':
                return t('project_map_count_figures', { count: n })
              case 'project_map_count_tables':
                return t('project_map_count_tables', { count: n })
              case 'project_map_count_equations':
                return t('project_map_count_equations', { count: n })
              default:
                return t('project_map_count_papers', { count: n })
            }
          }),
      ].join(' · ')
    }
    return {
      plural,
      single,
      kindOf,
      short,
      long,
      detail,
      group,
      inMap,
      line,
      summary,
      shorten,
    }
  }, [t])
}
