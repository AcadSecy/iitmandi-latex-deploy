import { Check } from '@phosphor-icons/react'

const RADIUS = 20
const LENGTH = 2 * Math.PI * RADIUS

/** How much of the round is done; the words beside it say the same */
export default function ProgressRing({
  done,
  total,
  size = 48,
}: {
  done: number
  total: number
  size?: number
}) {
  const share = total === 0 ? 0 : done / total
  return (
    <span
      className="revision-ring"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 48 48" width={size} height={size}>
        <circle className="revision-ring-track" cx="24" cy="24" r={RADIUS} />
        {/* at 0 the round ends of the line would show as a dot */}
        <circle
          className="revision-ring-value"
          data-empty={share === 0}
          cx="24"
          cy="24"
          r={RADIUS}
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - share)}
        />
      </svg>
      <span className="revision-ring-text">
        {share === 1 ? (
          <Check size={size / 2.4} weight="bold" />
        ) : (
          `${Math.round(share * 100)}%`
        )}
      </span>
    </span>
  )
}
