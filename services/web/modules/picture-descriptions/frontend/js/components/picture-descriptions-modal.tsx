import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Image } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import type { PreviewPath } from '../../../../../types/preview-path'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import ReaderWindow, {
  EmptyState,
} from '../../../../todo-list/frontend/js/components/reader-window'
import type { Loaded } from '../../../../todo-list/frontend/js/use-project-reader'
import { useReport } from '../../../../todo-list/frontend/js/use-report'
import { movedTo } from '../../../../todo-list/frontend/js/whole-document'
import { withDescription, type Description } from '../description'
import { readPictures, type Picture } from '../pictures'
import PictureCard from './picture-card'
import '../../stylesheets/picture-descriptions.scss'

export default function PictureDescriptionsModal({
  load,
  openPlace,
  previewOf,
  onMakeAccessible,
  onClose,
}: {
  load: () => Promise<Loaded>
  openPlace: (place: Place) => void
  previewOf: (paths: string[]) => PreviewPath | null
  /** opens the window "Accessible PDF"; missing when that is not there */
  onMakeAccessible?: () => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { trackedWrite } = usePermissionsContext()
  const reader = useReport(load, ({ files, root }, pause, signal) =>
    readPictures(files, root, pause, signal)
  )
  const { state, busy, change } = reader
  const report = state.status === 'ready' ? state.report : null
  const [texts, setTexts] = useState<Record<string, string>>({})
  const [onlyLeft, setOnlyLeft] = useState(false)
  // those that were saved now stay where they are
  const [saved, setSaved] = useState<string[]>([])

  const pictures = report?.pictures ?? []
  const left = pictures.filter(({ description }) => !description).length
  const done = pictures.length - left
  const shown = onlyLeft
    ? pictures.filter(
        ({ id, description }) => !description || saved.includes(id)
      )
    : pictures

  const save = async (picture: Picture, wanted: Description) => {
    const { path, from, to, source, id } = picture
    const before = report!.files.get(path)!
    const isDone = await change(
      path,
      now => {
        const at = movedTo(before, now, from, to)
        if (at === null || !now.startsWith(source, at)) return null
        const start = now.lastIndexOf('\n', at - 1) + 1
        const indent = /^[ \t]*/.exec(now.slice(start, at))![0]
        const next = withDescription(source, wanted, indent)
        return next === null || next === source
          ? null
          : [{ from: at, to: at + source.length, insert: next }]
      },
      wanted === null
        ? t('picture_desc_removed', { file: path })
        : wanted === 'decoration'
          ? t('picture_desc_marked', { file: path })
          : t('picture_desc_saved', { file: path })
    )
    if (!isDone) return
    setSaved(saved => [...saved, id])
    setTexts(({ [id]: _, ...others }) => others)
  }

  const pdfNote = report && report.pictures.length > 0 && (
    <>
      {report.pdf === 'slides' && (
        <p className="project-reader-note">{t('picture_desc_slides')}</p>
      )}
      {report.pdf === 'plain' && (
        <div className="picture-desc-pdf">
          <p>{t('picture_desc_plain')}</p>
          {onMakeAccessible && trackedWrite && (
            <OLButton variant="secondary" size="sm" onClick={onMakeAccessible}>
              {t('picture_desc_make_accessible')}
            </OLButton>
          )}
        </div>
      )}
    </>
  )

  return (
    <ReaderWindow
      id="picture-descriptions-modal"
      title={t('toolbox_picture_descriptions')}
      reader={reader}
      onClose={onClose}
    >
      {() =>
        report === null ? (
          <EmptyState
            title={t('picture_desc_no_main')}
            text={t('picture_desc_no_main_text')}
          />
        ) : pictures.length === 0 ? (
          <EmptyState
            icon={<Image size={48} weight="duotone" aria-hidden />}
            title={t('picture_desc_none')}
            text={t('picture_desc_none_text')}
          />
        ) : (
          <>
            <div className="picture-desc-head">
              <div>
                <p role="status">
                  <strong>
                    {left === 0
                      ? t('picture_desc_all_done')
                      : t('picture_desc_left', { count: left })}
                  </strong>
                  {left === 0 && (
                    <CheckCircle size={24} weight="duotone" aria-hidden />
                  )}
                  <span>
                    {t('picture_desc_progress', {
                      done,
                      count: pictures.length,
                    })}
                  </span>
                </p>
                <div className="picture-desc-bar" aria-hidden>
                  <span
                    style={{ width: `${(done / pictures.length) * 100}%` }}
                  />
                </div>
              </div>
              {left > 0 && done > 0 && (
                <div
                  className="project-reader-chips"
                  role="group"
                  aria-label={t('picture_desc_show')}
                >
                  <button
                    type="button"
                    aria-pressed={!onlyLeft}
                    onClick={() => setOnlyLeft(false)}
                  >
                    {t('picture_desc_all')} <span>{pictures.length}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={onlyLeft}
                    onClick={() => {
                      setSaved([])
                      setOnlyLeft(true)
                    }}
                  >
                    {t('picture_desc_only_left')} <span>{left}</span>
                  </button>
                </div>
              )}
            </div>
            <details className="picture-desc-help">
              <summary>{t('picture_desc_help')}</summary>
              <p>{t('picture_desc_help_rule')}</p>
              <dl>
                <dt>{t('picture_desc_help_graph')}</dt>
                <dd>{t('picture_desc_help_graph_text')}</dd>
                <dt>{t('picture_desc_help_photo')}</dt>
                <dd>{t('picture_desc_help_photo_text')}</dd>
                <dt>{t('picture_desc_help_diagram')}</dt>
                <dd>{t('picture_desc_help_diagram_text')}</dd>
              </dl>
              <p>{t('picture_desc_help_decoration')}</p>
            </details>
            <ul className="picture-desc-list">
              {shown.map(picture => (
                <PictureCard
                  key={picture.id}
                  picture={picture}
                  preview={previewOf(picture.candidates)}
                  text={
                    texts[picture.id] ??
                    (picture.description && picture.description !== 'decoration'
                      ? picture.description.alt
                      : '')
                  }
                  canEdit={trackedWrite}
                  busy={busy}
                  onText={text => setTexts({ ...texts, [picture.id]: text })}
                  onSave={wanted => save(picture, wanted)}
                  onOpen={openPlace}
                />
              ))}
            </ul>
            {pdfNote}
          </>
        )
      }
    </ReaderWindow>
  )
}
