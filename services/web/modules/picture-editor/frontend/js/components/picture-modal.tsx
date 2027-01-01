import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ImageBroken, Images } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLSpinner from '@/shared/components/ol/ol-spinner'
import Notification from '@/shared/components/notification'
import { debugConsole } from '@/utils/debugging'
import { PasteImageError } from '../../../../paste-image/frontend/js/utils/upload-pasted-image'
import { pasteImageErrorText } from '../../../../paste-image/frontend/js/components/paste-image-toasts'
import { isWhole, regionSize, Size, WHOLE } from '../geometry'
import { NO_LIGHT } from '../pixels'
import {
  Edit,
  freeCanvas,
  makeFile,
  openPicture,
  PictureError,
} from '../render'
import { PictureInfo, readPictureInfo, withDensity } from '../picture-info'
import { Change, IncludeTarget, renamedInclude } from '../include-target'
import PictureWorkshop, { Made } from './picture-workshop'
import '../../stylesheets/picture-editor.scss'

export type ProjectPicture = { path: string; name: string; url: string | null }
export type Saved = {
  path: string
  /** Whether it is in the text now; null when that was not asked for */
  used: boolean | null
}

type Opened = {
  picture: ProjectPicture
  source: HTMLCanvasElement
  size: Size
  bytes: number
  info: PictureInfo
}
type State =
  | { status: 'choose' }
  | { status: 'opening' }
  | { status: 'failed'; reason: 'unreadable' | 'too-large' | 'not-loaded' }
  | ({ status: 'edit' } & Opened)
  | { status: 'done'; saved: Saved }

/** A large photo gets the size that is sharp over the width of a page */
const LARGE = 2000

function firstEdit({ size, info, source }: Opened): Edit {
  const isLarge = Math.max(size.width, size.height) > LARGE * 1.2
  return {
    quarter: 0,
    tilt: 0,
    crop: WHOLE,
    ...NO_LIGHT,
    marks: [],
    longest:
      isLarge && Math.max(source.width, source.height) > LARGE ? LARGE : null,
    format: info.type === 'png' ? 'png' : 'jpg',
  }
}

const isUntouched = (edit: Edit, first: Edit) =>
  (Object.keys(first) as (keyof Edit)[]).every(key => edit[key] === first[key])

/** Chooses a picture, changes it and saves it as a new file */
export default function PictureModal({
  pictures,
  named,
  isLooking,
  target,
  onSave,
  onClose,
}: {
  pictures: ProjectPicture[]
  /** The picture at the cursor, when it is a photo of the project */
  named: ProjectPicture | null
  /** Whether the main file is still read to find it */
  isLooking: boolean
  target: IncludeTarget | null
  onSave: (
    file: Blob,
    extension: 'jpg' | 'png',
    picture: ProjectPicture,
    use: boolean,
    change: Change
  ) => Promise<Saved>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [state, setState] = useState<State>({ status: 'choose' })
  const [use, setUse] = useState(true)
  const [problem, setProblem] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const latest = useRef<{ edit: Edit; made: Made | null } | null>(null)
  const [edit, setEdit] = useState<Edit | null>(null)
  const first = useRef<Edit | null>(null)
  const loading = useRef<AbortController | null>(null)
  const source = useRef<HTMLCanvasElement | null>(null)
  const chose = useRef(false)

  const open = useCallback(
    async (picture: ProjectPicture) => {
      chose.current = true
      loading.current?.abort()
      const controller = new AbortController()
      loading.current = controller
      freeCanvas(source.current)
      setState({ status: 'opening' })
      setProblem(null)
      try {
        if (!picture.url) throw new Error('no address for the picture')
        const response = await fetch(picture.url, { signal: controller.signal })
        if (!response.ok) throw new Error(`picture: ${response.status}`)
        const blob = await response.blob()
        const info = readPictureInfo(await blob.arrayBuffer())
        // the address may not say what it is
        const typed = info.type
          ? new Blob([blob], { type: `image/${info.type}` })
          : blob
        const { source: canvas, size } = await openPicture(typed)
        if (controller.signal.aborted) {
          freeCanvas(canvas)
          return
        }
        source.current = canvas
        const opened = { picture, source: canvas, size, bytes: blob.size, info }
        first.current = firstEdit(opened)
        setEdit(first.current)
        setUse(!target || picture.path === named?.path)
        setState({ status: 'edit', ...opened })
      } catch (error) {
        if (controller.signal.aborted) return
        debugConsole.error(error)
        setState({
          status: 'failed',
          reason: error instanceof PictureError ? error.code : 'not-loaded',
        })
      }
    },
    [named, target]
  )

  // the picture at the cursor is opened by itself
  useEffect(() => {
    if (named && !chose.current) open(named)
  }, [named, open])
  useEffect(
    () => () => {
      loading.current?.abort()
      freeCanvas(source.current)
    },
    []
  )

  const onMade = useCallback((edit: Edit, made: Made | null) => {
    latest.current = { edit, made }
    setEdit(edit)
  }, [])

  const isSame = state.status === 'edit' && state.picture.path === named?.path
  const change: Change | null =
    state.status === 'edit' && edit
      ? {
          isSame,
          isCropped: !isWhole(edit.crop) || edit.tilt !== 0,
          isTurned: edit.quarter !== 0 || state.info.orientation !== 1,
        }
      : null
  const dropped =
    use && target && change ? renamedInclude(target, 'x', change).dropped : []
  const canSave =
    state.status === 'edit' &&
    edit !== null &&
    first.current !== null &&
    (!isUntouched(edit, first.current) ||
      edit.longest !== null ||
      state.info.hasPlace)

  const save = async () => {
    if (state.status !== 'edit' || !latest.current || !change) return
    const { picture, source, size, info } = state
    setSaving(true)
    setProblem(null)
    try {
      const { edit, made } = latest.current
      const { blob, size: newSize } = made ?? (await makeFile(source, edit))
      // the part of the old picture that is left, as large as it was in LaTeX
      const left = regionSize(size, edit, edit.crop)
      const bytes = withDensity(
        await blob.arrayBuffer(),
        ((info.density ?? 72) * newSize.width) / left.width
      )
      const saved = await onSave(
        new Blob([bytes], { type: blob.type }),
        edit.format,
        picture,
        use,
        change
      )
      if (saved.used) onClose()
      else setState({ status: 'done', saved })
    } catch (error) {
      debugConsole.error(error)
      setProblem(
        pasteImageErrorText(
          t,
          error instanceof PasteImageError ? error.code : 'generic'
        )
      )
    } finally {
      setSaving(false)
    }
  }

  const isEditing = state.status === 'edit'
  const showsList = state.status === 'choose' && !isLooking
  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="picture-editor-modal"
      dialogClassName={isEditing ? 'picture-editor-dialog' : undefined}
      fullscreen="md-down"
      scrollable
      // a click beside the dialog would throw the work away
      backdrop={isEditing ? 'static' : true}
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#picture-editor-modal .modal-body'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>
          {isEditing
            ? t('picture_editor_title', { name: state.picture.name })
            : t('toolbox_picture_editor')}
        </OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="picture-editor" tabIndex={-1}>
        {problem && (
          <Notification type="error" content={problem} className="mb-3" />
        )}
        {(state.status === 'opening' ||
          (!showsList && state.status === 'choose')) && (
          <div className="picture-editor-message" role="status">
            <OLSpinner size="lg" />
            <p>{t('picture_editor_opening')}</p>
          </div>
        )}
        {state.status === 'failed' && (
          <div className="picture-editor-message" role="alert">
            <ImageBroken size={40} aria-hidden="true" />
            <p>
              {t(
                state.reason === 'too-large'
                  ? 'picture_editor_too_large'
                  : state.reason === 'unreadable'
                    ? 'picture_editor_unreadable'
                    : 'picture_editor_not_loaded'
              )}
            </p>
          </div>
        )}
        {showsList && (
          <Choice
            pictures={pictures}
            other={target && !named ? target.name : null}
            onChoose={open}
          />
        )}
        {isEditing && first.current && (
          <PictureWorkshop
            key={state.picture.path}
            source={state.source}
            first={first.current}
            old={state}
            onMade={onMade}
          />
        )}
        {state.status === 'done' && (
          <div className="picture-editor-message" role="status">
            <p>
              {t('picture_editor_saved', { path: state.saved.path })}
              {state.saved.used === false && (
                <> {t('picture_editor_not_used')}</>
              )}
            </p>
          </div>
        )}
      </OLModalBody>
      <OLModalFooter className="picture-editor-footer">
        {isEditing && (
          <div className="picture-editor-notes">
            <OLFormCheckbox
              id="picture-editor-use"
              label={
                target
                  ? isSame
                    ? t('picture_editor_use')
                    : t('picture_editor_use_instead', { name: target.name })
                  : t('picture_editor_use_figure')
              }
              checked={use}
              onChange={event => setUse(event.target.checked)}
            />
            <p>
              {t(
                state.info.hasPlace
                  ? 'picture_editor_place'
                  : 'picture_editor_keeps_old'
              )}
              {dropped.length > 0 && (
                <>
                  {' '}
                  {t('picture_editor_dropped', { options: dropped.join(', ') })}
                </>
              )}
            </p>
          </div>
        )}
        {(isEditing || state.status === 'failed') && pictures.length > 1 && (
          <OLButton
            variant="ghost"
            onClick={() => {
              chose.current = true
              setState({ status: 'choose' })
            }}
            disabled={saving}
          >
            {t('picture_editor_other')}
          </OLButton>
        )}
        <OLButton
          variant="secondary"
          className={isEditing ? 'picture-editor-cancel' : undefined}
          onClick={onClose}
          disabled={saving}
        >
          {isEditing ? t('cancel') : t('close')}
        </OLButton>
        {isEditing && (
          <OLButton
            variant="primary"
            onClick={save}
            disabled={!canSave}
            isLoading={saving}
            loadingLabel={t('picture_editor_saving')}
          >
            {t('picture_editor_save')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

/** The pictures of the project to choose from */
function Choice({
  pictures,
  other,
  onChoose,
}: {
  pictures: ProjectPicture[]
  /** What is at the cursor and can't be changed here */
  other: string | null
  onChoose: (picture: ProjectPicture) => void
}) {
  const { t } = useTranslation()
  if (pictures.length === 0) {
    return (
      <div className="picture-editor-message">
        <Images size={40} aria-hidden="true" />
        <p>{t('picture_editor_none')}</p>
      </div>
    )
  }
  return (
    <>
      <p>
        {other
          ? t('picture_editor_not_photo', { name: other })
          : t('picture_editor_choose')}
      </p>
      <ul className="picture-editor-list">
        {pictures.map(picture => (
          <li key={picture.path}>
            <button type="button" onClick={() => onChoose(picture)}>
              {picture.url ? (
                <img src={picture.url} alt="" loading="lazy" decoding="async" />
              ) : (
                <ImageBroken size={32} aria-hidden="true" />
              )}
              <span>{picture.path}</span>
            </button>
          </li>
        ))}
      </ul>
    </>
  )
}
