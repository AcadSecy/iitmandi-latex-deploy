import type { Kind } from '../read-document'

/** The shape that stands for a kind of item in the map */
export default function KindIcon({
  kind,
  colour,
}: {
  kind: Kind
  colour?: string
}) {
  return (
    <svg
      className={`project-map-icon project-map-icon-${kind}`}
      viewBox="0 0 16 16"
      width="14"
      height="14"
      aria-hidden="true"
      style={colour ? { color: colour } : undefined}
    >
      {kind === 'figure' ? (
        <rect x="2.5" y="2.5" width="11" height="11" rx="1" />
      ) : kind === 'table' ? (
        <rect x="1" y="4" width="14" height="8" rx="1" />
      ) : kind === 'equation' ? (
        <path d="M8 1l7 7-7 7-7-7z" />
      ) : kind === 'theorem' ? (
        <path d="M8 1.5l7 12.5H1z" />
      ) : kind === 'listing' ? (
        <path d="M4.5 2h7L15 8l-3.5 6h-7L1 8z" />
      ) : kind === 'paper' ? (
        <circle
          cx="8"
          cy="8"
          r="5.5"
          fillOpacity="0.3"
          stroke="currentColor"
          strokeWidth="1.8"
        />
      ) : (
        <circle cx="8" cy="8" r="6.5" />
      )}
    </svg>
  )
}
