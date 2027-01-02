import {
  KeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowsIn,
  ArrowUUpLeft,
  ArrowUUpRight,
  Crop as CropIcon,
  Icon,
  PencilSimple,
  Sun,
} from '@phosphor-icons/react'
import { debugConsole } from '@/utils/debugging'
import { useHistory } from '../../../../circuit-maker/frontend/js/use-history'
import { cropOfShape, frameSize, Point, Size } from '../geometry'
import { Mark, MarkKind } from '../marks'
import { Edit, makeFile } from '../render'
import EditPanel, { Look, ShapeName, SHAPES } from './edit-panel'
import PictureStage, { Mode } from './picture-stage'

const MODES: { mode: Mode; icon: Icon }[] = [
  { mode: 'crop', icon: CropIcon },
  { mode: 'light', icon: Sun },
  { mode: 'draw', icon: PencilSimple },
  { mode: 'size', icon: ArrowsIn },
]

export type Made = { edit: Edit; blob: Blob; size: Size }

/** 410 KB or 4.2 MB */
export const bytesText = (bytes: number, language?: string) => {
  const number = (value: number, digits: number) =>
    value.toLocaleString(language, { maximumFractionDigits: digits })
  return bytes < 1_000_000
    ? `${number(Math.max(1, bytes / 1000), 0)} KB`
    : `${number(bytes / 1_000_000, 1)} MB`
}

/** Everything that is done to one picture */
export default function PictureWorkshop({
  source,
  first,
  old,
  onMade,
}: {
  source: HTMLCanvasElement
  first: Edit
  old: { size: Size; bytes: number }
  /** The edit as it is now, with the file made of it when it's ready */
  onMade: (edit: Edit, made: Made | null) => void
}) {
  const { t, i18n } = useTranslation()
  const {
    now: edit,
    change,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useHistory<Edit>(() => first)
  const [mode, setMode] = useState<Mode>('crop')
  const [shape, setShape] = useState<ShapeName>('free')
  const [tool, setTool] = useState<MarkKind>('arrow')
  const [look, setLook] = useState<Look>({ colour: 'red', size: 'medium' })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selected = edit.marks.find(({ id }) => id === selectedId) ?? null
  const [made, setMade] = useState<Made | null>(null)
  const textInput = useRef<HTMLTextAreaElement>(null)

  const update = useCallback(
    (part: Partial<Edit>, tag?: string) =>
      change(edit => ({ ...edit, ...part }), tag ?? null),
    [change]
  )

  // the file is made when the hand rests, to show its real size
  useEffect(() => {
    onMade(edit, null)
    let current = true
    const timer = window.setTimeout(() => {
      makeFile(source, edit)
        .then(({ blob, size }) => {
          if (!current) return
          const made = { edit, blob, size }
          setMade(made)
          onMade(edit, made)
        })
        .catch(error => debugConsole.error(error))
    }, 500)
    return () => {
      current = false
      window.clearTimeout(timer)
    }
  }, [edit, onMade, source])

  const frame = useMemo(() => frameSize(source, edit), [edit, source])
  const ratio = useMemo(() => {
    const wanted = SHAPES.find(({ name }) => name === shape)?.ratio
    if (!wanted) return null
    // upright when the crop is
    const isUpright =
      frame.height * edit.crop.height > frame.width * edit.crop.width * 1.001
    return ((isUpright ? 1 / wanted : wanted) * frame.height) / frame.width
  }, [edit.crop, frame, shape])

  const chooseShape = (name: ShapeName) => {
    setShape(name)
    const wanted = SHAPES.find(shape => shape.name === name)?.ratio
    if (!wanted) return
    const isUpright =
      frame.height * edit.crop.height > frame.width * edit.crop.width * 1.001
    update({
      crop: cropOfShape(
        edit.crop,
        ((isUpright ? 1 / wanted : wanted) * frame.height) / frame.width
      ),
    })
  }

  const add = (a: Point, b: Point) => {
    const id = Math.max(0, ...edit.marks.map(({ id }) => id)) + 1
    const mark: Mark = {
      id,
      kind: tool,
      a,
      b,
      text: tool === 'text' ? t('picture_editor_first_words') : '',
      ...look,
    }
    update({ marks: [...edit.marks, mark] })
    setSelectedId(id)
    if (tool === 'text') {
      // the field is there after the next drawing
      window.setTimeout(() => textInput.current?.select())
    }
  }
  const putMark = (mark: Mark, tag?: string) =>
    update(
      {
        marks: edit.marks.map(other => (other.id === mark.id ? mark : other)),
      },
      tag && `${mark.id} ${tag}`
    )
  const remove = () =>
    selected &&
    update({ marks: edit.marks.filter(({ id }) => id !== selected.id) })

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return
    // text fields have an undo of their own
    if (event.target instanceof HTMLTextAreaElement) return
    const key = event.key.toLowerCase()
    if (key === 'z' && !event.shiftKey) undo()
    else if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const button = (
    label: string,
    Picture: Icon,
    onClick: () => void,
    can: boolean
  ) => (
    <button
      type="button"
      className="picture-editor-icon"
      aria-label={t(label)}
      title={t(label)}
      disabled={!can}
      onClick={onClick}
    >
      <Picture size={20} aria-hidden="true" />
    </button>
  )
  const isNew = made?.edit === edit
  const sizeText = ({ width, height }: Size, bytes: number) =>
    `${width} × ${height}, ${bytesText(bytes, i18n.language)}`

  return (
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className="picture-editor-workshop" onKeyDown={onKeyDown}>
      <div className="picture-editor-bar">
        <div
          className="picture-editor-modes"
          role="group"
          aria-label={t('picture_editor_parts')}
        >
          {MODES.map(({ mode: name, icon: Icon }) => (
            <button
              key={name}
              type="button"
              aria-pressed={mode === name}
              onClick={() => setMode(name)}
            >
              <Icon size={20} aria-hidden="true" />
              <span>{t(`picture_editor_mode_${name}`)}</span>
            </button>
          ))}
        </div>
        {button('undo', ArrowUUpLeft, undo, canUndo)}
        {button('redo', ArrowUUpRight, redo, canRedo)}
      </div>
      <PictureStage
        source={source}
        edit={edit}
        mode={mode}
        ratio={ratio}
        tool={tool}
        selected={selected}
        onCrop={(crop, tag) => update({ crop }, tag)}
        onSelect={mark => setSelectedId(mark?.id ?? null)}
        onAdd={add}
        onMark={putMark}
        onDelete={remove}
      />
      <div className="picture-editor-panel">
        <EditPanel
          ref={textInput}
          mode={mode}
          source={source}
          edit={edit}
          shape={shape}
          tool={tool}
          look={look}
          selected={selected}
          onChange={update}
          onShape={chooseShape}
          onTool={kind => {
            setTool(kind)
            setSelectedId(null)
          }}
          onLook={setLook}
          onMark={putMark}
          onSelect={mark => setSelectedId(mark.id)}
          onDelete={remove}
        />
      </div>
      <dl className="picture-editor-sizes-now">
        <div>
          <dt>{t('picture_editor_before')}</dt>
          <dd>{sizeText(old.size, old.bytes)}</dd>
        </div>
        <div>
          <dt>{t('picture_editor_after')}</dt>
          <dd aria-live="polite" data-old={!isNew || undefined}>
            {made
              ? sizeText(made.size, made.blob.size)
              : t('picture_editor_measuring')}
          </dd>
        </div>
      </dl>
    </div>
  )
}
