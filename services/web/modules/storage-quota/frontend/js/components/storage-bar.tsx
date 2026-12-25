import { NEARLY_FULL } from '../storage-status'
import '../../stylesheets/storage-bar.scss'

// A thin bar showing how much of the available storage is used
function StorageBar({ share, label }: { share: number; label: string }) {
  const percent = Number.isFinite(share)
    ? Math.min(100, Math.max(0, Math.round(share * 100)))
    : 0
  const danger = Number.isFinite(share) && share >= NEARLY_FULL
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={percent}
      className="storage-bar"
    >
      <div
        className={
          danger ? 'storage-bar-fill storage-bar-fill-danger' : 'storage-bar-fill'
        }
        style={{ width: `${percent}%` }}
      />
    </div>
  )
}

export default StorageBar
