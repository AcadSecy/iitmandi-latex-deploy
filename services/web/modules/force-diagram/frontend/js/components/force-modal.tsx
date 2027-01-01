import { KeyboardEvent, useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowCounterClockwise,
  ArrowUUpLeft,
  ArrowUUpRight,
  CornersOut,
  Icon,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  Trash,
} from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormFeedback from '@/shared/components/ol/ol-form-feedback'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import Notification from '@/shared/components/notification'
import { useHistory } from '../../../../circuit-maker/frontend/js/use-history'
import { Ink, isBody, Item } from '../model'
import {
  addForces,
  canTurn,
  components,
  putItem,
  quickForce,
  removeItem,
  turnItem,
} from '../edit'
import { pictureBox } from '../layout'
import {
  Frame,
  isLabelName,
  pictureCode,
  pictureProblem,
  usualInkOf,
} from '../tikz-code'
import { HINTS } from '../names'
import { centred, Starter, STARTERS } from '../starters'
import ForceCanvas, { CanvasHandle, Tool } from './force-canvas'
import ForcePalette from './force-palette'
import ItemPanel from './item-panel'
import PictureDrawing from './picture-drawing'
import '../../stylesheets/force-diagram.scss'

// in centimetres, between common margins
const PAGE_WIDTH = 13

// A drawing that was closed without being inserted, until the page is left
let unfinished: Item[] | null = null

/** Draws mechanics pictures, written as TikZ */
export default function ForceModal({
  opened,
  unreadable,
  hasPreamble,
  onInsert,
  onCancel,
}: {
  /** The picture at the cursor, to change it */
  opened: { items: Item[]; frame: Frame } | null
  /** Whether the cursor is in a picture that this tool can't read */
  unreadable: boolean
  hasPreamble: boolean
  onInsert: (code: string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const {
    now: items,
    change,
    undo,
    redo,
    canUndo,
    canRedo,
  } = useHistory<Item[]>(() => (opened ? centred(opened.items) : []))
  const [tool, setTool] = useState<Tool>(opened ? 'select' : 'block')
  const [ink, setInk] = useState<Ink>(() => {
    const usual = opened ? usualInkOf(opened.items) : 'black'
    return usual === 'black' &&
      !opened?.items.some(({ kind }) => kind === 'force')
      ? 'red'
      : usual
  })
  const [selectedId, setSelectedId] = useState<number | null>(null)
  const selected = items.find(({ id }) => id === selectedId) ?? null
  const [kept, setKept] = useState(opened ? null : unfinished)
  const frame = opened?.frame
  const [isFigure, setIsFigure] = useState(frame?.type === 'figure')
  const [caption, setCaption] = useState(
    frame?.type === 'figure' ? frame.caption : ''
  )
  const [label, setLabel] = useState(
    frame?.type === 'figure' ? frame.label : ''
  )
  const canvas = useRef<CanvasHandle>(null)
  const labelInput = useRef<HTMLInputElement>(null)

  const replace = useCallback(
    (next: Item[], id: number) => {
      change(() => next)
      setSelectedId(id)
    },
    [change]
  )
  const edit = (item: Item, tag?: string) => {
    if (item.kind === 'force' && item.ink !== ink) setInk(item.ink)
    change(items => putItem(items, item), tag ? `${item.id} ${tag}` : null)
  }
  const remove = () => {
    if (!selected) return
    change(items => removeItem(items, selected.id))
    canvas.current?.focus()
  }
  const turn = () => selected && edit(turnItem(selected))

  const load = (next: Item[]) => {
    change(() => next)
    setSelectedId(null)
    setTool('select')
    // the new items have to be there first
    window.setTimeout(() => canvas.current?.fit())
  }

  const problem = pictureProblem(items)
  const cleanLabel = label.trim().replace(/^fig:/, '')
  const labelInvalid = isFigure && !isLabelName(cleanLabel)
  const code = useMemo(() => {
    if (problem) return ''
    const around: Frame =
      frame?.type === 'kept'
        ? frame
        : isFigure
          ? {
              type: 'figure',
              caption,
              label: cleanLabel,
              placement: frame?.type === 'figure' ? frame.placement : 'htbp',
            }
          : { type: 'center' }
    return pictureCode(items, around)
  }, [caption, cleanLabel, frame, isFigure, items, problem])

  const width = useMemo(() => {
    const box = pictureBox(items)
    return box ? box.right - box.left : 0
  }, [items])

  const cancel = () => {
    if (!opened && canUndo && items.length > 0) unfinished = items
    onCancel()
  }
  const insert = () => {
    if (problem || labelInvalid) return
    if (!opened) unfinished = null
    onInsert(code)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // from a field Escape goes back to the drawing first
    if (event.key === 'Escape') {
      if ((event.target as Element).id === 'force-diagram-canvas') return
      event.stopPropagation()
      canvas.current?.focus()
      return
    }
    if (!(event.ctrlKey || event.metaKey) || event.altKey) return
    const key = event.key.toLowerCase()
    // text fields have an undo of their own
    if (
      event.target instanceof HTMLInputElement &&
      event.target.type !== 'checkbox' &&
      event.target.type !== 'radio' &&
      key !== 'enter'
    ) {
      return
    }
    if (key === 'enter') insert()
    else if (key === 'z' && !event.shiftKey) undo()
    else if (key === 'y' || (key === 'z' && event.shiftKey)) redo()
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  const button = (
    label: string,
    Picture: Icon,
    onClick: () => void,
    disabled = false
  ) => (
    <button
      type="button"
      className="force-diagram-icon"
      aria-label={t(label)}
      title={t(label)}
      disabled={disabled}
      onClick={onClick}
    >
      <Picture size={20} aria-hidden="true" />
    </button>
  )

  return (
    <OLModal
      show
      themed
      onHide={cancel}
      // a click beside the dialog would throw the drawing away
      backdrop="static"
      scrollable
      dialogClassName="force-diagram-dialog"
      id="force-diagram-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('force-diagram-canvas') ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>
          {opened ? t('force_diagram_edit_title') : t('force_diagram_title')}
        </OLModalTitle>
      </OLModalHeader>
      <OLModalBody tabIndex={-1}>
        {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
        <div className="force-diagram" onKeyDown={onKeyDown}>
          {unreadable && (
            <Notification
              type="info"
              className="mb-3"
              content={t('force_diagram_unreadable')}
            />
          )}
          {!hasPreamble && (
            <p className="text-muted">{t('force_diagram_no_preamble')}</p>
          )}
          <div className="force-diagram-board">
            <ForcePalette
              tool={tool}
              onTool={tool => {
                setTool(tool)
                if (tool !== 'select') setSelectedId(null)
              }}
            />
            <div className="force-diagram-middle">
              <div className="force-diagram-toolbar" role="group">
                {button('undo', ArrowUUpLeft, undo, !canUndo)}
                {button('redo', ArrowUUpRight, redo, !canRedo)}
                <span className="force-diagram-gap" />
                {button(
                  'circuit_maker_rotate',
                  ArrowCounterClockwise,
                  turn,
                  !selected || !canTurn(selected)
                )}
                {button('delete', Trash, remove, !selected)}
                <span className="force-diagram-gap" />
                {button('zoom_out', MagnifyingGlassMinus, () =>
                  canvas.current?.zoom(0.8)
                )}
                {button('zoom_in', MagnifyingGlassPlus, () =>
                  canvas.current?.zoom(1.25)
                )}
                {button('circuit_maker_fit', CornersOut, () =>
                  canvas.current?.fit()
                )}
                <span className="force-diagram-spring" />
                {selected && (
                  <OLButton
                    variant="ghost"
                    size="sm"
                    className="force-diagram-examples"
                    onClick={() => setSelectedId(null)}
                  >
                    {t('force_diagram_examples')}
                  </OLButton>
                )}
              </div>
              <ForceCanvas
                ref={canvas}
                items={items}
                tool={tool}
                ink={ink}
                selected={selected}
                onTool={setTool}
                onSelect={item => setSelectedId(item?.id ?? null)}
                onChange={replace}
                onDelete={remove}
                onTurn={turn}
                onEdit={() => labelInput.current?.focus()}
                hint={t(
                  tool === 'select' ? 'force_diagram_hint_select' : HINTS[tool]
                )}
              />
            </div>
            <div className="force-diagram-side">
              {selected ? (
                <ItemPanel
                  key={selected.id}
                  ref={labelInput}
                  item={selected}
                  items={items}
                  onChange={edit}
                  onForce={name => {
                    if (!isBody(selected)) return
                    change(items =>
                      addForces(
                        items,
                        quickForce(name, selected, items, { ink })
                      )
                    )
                  }}
                  onComponents={() => {
                    if (selected.kind !== 'force') return
                    change(items =>
                      addForces(items, components(selected, items))
                    )
                  }}
                  onDelete={remove}
                  onDone={() => canvas.current?.focus()}
                />
              ) : (
                <Starters
                  kept={items.length === 0 ? kept : null}
                  onStart={load}
                  onKept={items => {
                    load(items)
                    setKept(null)
                  }}
                />
              )}
            </div>
          </div>

          <div className="force-diagram-options">
            {frame?.type !== 'kept' && (
              <OLFormCheckbox
                id="force-diagram-figure"
                label={t('circuit_maker_figure')}
                checked={isFigure}
                onChange={event => setIsFigure(event.target.checked)}
              />
            )}
          </div>
          {isFigure && (
            <div className="force-diagram-figure">
              <OLFormGroup controlId="force-diagram-caption">
                <OLFormLabel>{t('circuit_maker_caption')}</OLFormLabel>
                <OLFormControl
                  value={caption}
                  onChange={event => setCaption(event.target.value)}
                />
              </OLFormGroup>
              <OLFormGroup controlId="force-diagram-figure-label">
                <OLFormLabel>{t('circuit_maker_figure_label')}</OLFormLabel>
                <OLFormControl
                  className="font-monospace"
                  placeholder="block-on-slope"
                  spellCheck={false}
                  autoComplete="off"
                  value={label}
                  disabled={!caption.trim()}
                  onChange={event => setLabel(event.target.value)}
                  isInvalid={labelInvalid}
                />
                {labelInvalid && (
                  <OLFormFeedback type="invalid" className="d-block">
                    {t('circuit_maker_figure_label_invalid')}
                  </OLFormFeedback>
                )}
              </OLFormGroup>
            </div>
          )}
          {width > PAGE_WIDTH && (
            <p className="force-diagram-wide">
              {t('force_diagram_wide', {
                width: Math.ceil(width),
                page: PAGE_WIDTH,
              })}
            </p>
          )}
          {code && (
            <details className="force-diagram-code">
              <summary>{t('latex_to_insert')}</summary>
              <pre data-testid="force-diagram-code">
                <code>{code}</code>
              </pre>
            </details>
          )}
        </div>
      </OLModalBody>
      <OLModalFooter>
        {problem && problem !== 'empty' && (
          <span className="force-diagram-problem" role="alert">
            {t(
              problem === 'text'
                ? 'circuit_maker_problem_text'
                : 'force_diagram_problem_pulley'
            )}
          </span>
        )}
        <OLButton variant="secondary" onClick={cancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={problem !== null || labelInvalid}
          onClick={insert}
        >
          {opened ? t('circuit_maker_update') : t('insert')}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

function Starters({
  kept,
  onStart,
  onKept,
}: {
  kept: Item[] | null
  onStart: (items: Item[]) => void
  onKept: (items: Item[]) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="force-diagram-starters">
      {kept && (
        <OLButton
          variant="secondary"
          size="sm"
          className="force-diagram-kept"
          onClick={() => onKept(kept)}
        >
          {t('circuit_maker_kept')}
        </OLButton>
      )}
      <h3 id="force-diagram-starters-title">{t('circuit_maker_starters')}</h3>
      <ul aria-labelledby="force-diagram-starters-title">
        {STARTERS.map(starter => (
          <li key={starter.name}>
            <button
              type="button"
              onClick={() => onStart(centred(starter.items))}
            >
              <Thumbnail starter={starter} />
              <span>{t(starter.name)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function Thumbnail({ starter: { items } }: { starter: Starter }) {
  const { left, right, top, bottom } = pictureBox(items)!
  return (
    <svg
      viewBox={`${left} ${-top} ${right - left} ${top - bottom}`}
      aria-hidden="true"
      focusable="false"
    >
      {/* names would be too small to read */}
      <PictureDrawing items={items} withText={false} />
    </svg>
  )
}

/** Forgets the drawing that was closed, for tests */
export const forgetUnfinished = () => {
  unfinished = null
}
