import type { MapNode } from '../read-document'
import type { Names } from '../use-names'
import KindIcon from './kind-icon'

export type Actions = {
  names: Names
  colourOf: (node: MapNode) => string
  select: (id: string) => void
  selectedId: string | null
}

/** One item of the document in a list; it is shown on the map when chosen */
export default function ItemButton({
  node,
  actions,
  note,
}: {
  node: MapNode
  actions: Actions
  note?: string
}) {
  const { names, colourOf, select, selectedId } = actions
  const detail = names.detail(node)
  return (
    <button
      type="button"
      className="project-map-item"
      aria-current={selectedId === node.id ? 'true' : undefined}
      onClick={() => select(node.id)}
    >
      <KindIcon kind={node.kind} colour={colourOf(node)} />
      <span className="project-map-item-text">
        <span className="project-map-item-name">{names.short(node)}</span>
        {detail && (
          <span className="project-map-item-detail">
            {' '}
            {names.shorten(detail, 110)}
          </span>
        )}
      </span>
      {note && <span className="project-map-item-note">{note}</span>}
    </button>
  )
}
