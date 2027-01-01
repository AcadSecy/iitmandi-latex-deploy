import { useState } from 'react'
import { File, FileImage, FilePdf } from '@phosphor-icons/react'
import type { Picture } from '../pictures'

export type Shown = { picture: Picture; url: string | null }

/** A picture of the project, or a tile for a file that can't be shown */
export default function PictureView({
  picture,
  url,
  onRatio,
}: Shown & { onRatio?: (path: string, ratio: number) => void }) {
  const [failed, setFailed] = useState(false)
  if (picture.kind === 'image' && url && !failed) {
    return (
      <img
        src={url}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        onLoad={event => {
          const { naturalWidth, naturalHeight, offsetWidth, offsetHeight } =
            event.currentTarget
          if (!(naturalWidth > 0 && naturalHeight > 0)) return
          const ratio = naturalWidth / naturalHeight
          // A photo may say that it has to be turned. The browser counts that
          // in its natural size, but LaTeX and the style here do not turn it.
          const drawn = offsetHeight > 0 ? offsetWidth / offsetHeight : ratio
          const turned = ratio > 1.05 ? drawn < 1 : ratio < 0.95 && drawn > 1
          onRatio?.(picture.path, turned ? 1 / ratio : ratio)
        }}
      />
    )
  }
  const Icon = { image: FileImage, pdf: FilePdf, eps: File }[picture.kind]
  return (
    <span className="figure-grid-tile">
      <Icon aria-hidden="true" />
      <span>{picture.kind === 'image' ? '' : picture.kind.toUpperCase()}</span>
    </span>
  )
}
