import { forwardRef, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowUpRight,
  Circle,
  Square,
  TextT,
  Trash,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import {
  Crop,
  fitted,
  isWhole,
  MOST_TILT,
  regionSize,
  Size,
  turnCrop,
  WHOLE,
} from '../geometry'
import { changesLight, NO_LIGHT } from '../pixels'
import {
  Mark,
  MARK_COLOURS,
  MARK_KINDS,
  MARK_SIZES,
  MarkColour,
  MarkKind,
  MarkSize,
} from '../marks'
import { Edit } from '../render'
import type { Mode } from './picture-stage'

/** Width divided by height; null keeps no shape */
export const SHAPES = [
  { name: 'free', ratio: null },
  { name: 'square', ratio: 1 },
  { name: '4_3', ratio: 4 / 3 },
  { name: '3_2', ratio: 3 / 2 },
  { name: '16_9', ratio: 16 / 9 },
] as const
export type ShapeName = (typeof SHAPES)[number]['name']
const SHAPE_LABELS: Record<ShapeName, string> = {
  free: '',
  square: '1:1',
  '4_3': '4:3',
  '3_2': '3:2',
  '16_9': '16:9',
}

const ICONS = {
  arrow: ArrowUpRight,
  box: Square,
  circle: Circle,
  text: TextT,
}

/** The sizes to choose from, in pixels along the longer side */
const LENGTHS = [
  { name: 'large', longest: 2000 },
  { name: 'medium', longest: 1400 },
  { name: 'small', longest: 900 },
] as const

export type Look = { colour: MarkColour; size: MarkSize }

/** What can be set in each part of the dialog */
const EditPanel = forwardRef<
  HTMLTextAreaElement,
  {
    mode: Mode
    source: Size
    edit: Edit
    shape: ShapeName
    tool: MarkKind
    look: Look
    selected: Mark | null
    onChange: (edit: Partial<Edit>, tag?: string) => void
    onShape: (shape: ShapeName) => void
    onTool: (tool: MarkKind) => void
    onLook: (look: Look) => void
    onMark: (mark: Mark, tag?: string) => void
    onSelect: (mark: Mark) => void
    onDelete: () => void
  }
>(function EditPanel(
  {
    mode,
    source,
    edit,
    shape,
    tool,
    look,
    selected,
    onChange,
    onShape,
    onTool,
    onLook,
    onMark,
    onSelect,
    onDelete,
  },
  textRef
) {
  const { t } = useTranslation()

  if (mode === 'crop') {
    const turn = (right: boolean) =>
      onChange({
        quarter: (edit.quarter + (right ? 1 : 3)) % 4,
        crop: turnCrop(edit.crop, right),
      })
    return (
      <>
        <Group title={t('picture_editor_turn')}>
          <div className="picture-editor-row">
            <OLButton variant="secondary" size="sm" onClick={() => turn(false)}>
              <ArrowCounterClockwise size={18} aria-hidden="true" />{' '}
              {t('picture_editor_turn_left')}
            </OLButton>
            <OLButton variant="secondary" size="sm" onClick={() => turn(true)}>
              <ArrowClockwise size={18} aria-hidden="true" />{' '}
              {t('picture_editor_turn_right')}
            </OLButton>
          </div>
        </Group>
        <Slider
          id="picture-editor-tilt"
          label={t('picture_editor_straighten')}
          value={edit.tilt}
          most={MOST_TILT}
          step={0.5}
          unit="°"
          onChange={tilt => onChange({ tilt }, 'tilt')}
        />
        <Group title={t('picture_editor_shape')}>
          <div className="picture-editor-row">
            {SHAPES.map(({ name }) => (
              <button
                key={name}
                type="button"
                className="picture-editor-chip"
                aria-pressed={shape === name}
                onClick={() => onShape(name)}
              >
                {SHAPE_LABELS[name] || t('picture_editor_shape_free')}
              </button>
            ))}
          </div>
        </Group>
        <OLButton
          variant="link"
          size="sm"
          disabled={isWhole(edit.crop) && edit.tilt === 0}
          onClick={() => {
            onShape('free')
            onChange({ crop: WHOLE as Crop, tilt: 0 })
          }}
        >
          {t('picture_editor_whole')}
        </OLButton>
      </>
    )
  }

  if (mode === 'light') {
    return (
      <>
        <div className="picture-editor-page">
          <OLFormCheckbox
            id="picture-editor-page"
            label={t('picture_editor_page')}
            checked={edit.page}
            onChange={event => onChange({ page: event.target.checked })}
          />
          <p>{t('picture_editor_page_text')}</p>
        </div>
        <Slider
          id="picture-editor-brightness"
          label={t('picture_editor_brightness')}
          value={edit.brightness}
          most={100}
          onChange={brightness => onChange({ brightness }, 'brightness')}
        />
        <Slider
          id="picture-editor-contrast"
          label={t('picture_editor_contrast')}
          value={edit.contrast}
          most={100}
          onChange={contrast => onChange({ contrast }, 'contrast')}
        />
        <OLFormCheckbox
          id="picture-editor-grey"
          label={t('picture_editor_grey')}
          checked={edit.grey}
          onChange={event => onChange({ grey: event.target.checked })}
        />
        <OLButton
          variant="link"
          size="sm"
          disabled={!changesLight(edit)}
          onClick={() => onChange(NO_LIGHT)}
        >
          {t('picture_editor_light_reset')}
        </OLButton>
      </>
    )
  }

  if (mode === 'draw') {
    const current = selected ?? look
    const setLook = (next: Partial<Look>) => {
      onLook({ colour: current.colour, size: current.size, ...next })
      if (selected) onMark({ ...selected, ...next })
    }
    return (
      <>
        <div className="picture-editor-tools" role="group">
          {MARK_KINDS.map(kind => {
            const Icon = ICONS[kind]
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={tool === kind}
                onClick={() => onTool(kind)}
              >
                <Icon size={22} aria-hidden="true" />
                {t(`picture_editor_mark_${kind}`)}
              </button>
            )
          })}
        </div>
        <p className="picture-editor-hint">
          {t(
            tool === 'text'
              ? 'picture_editor_hint_text'
              : 'picture_editor_hint_draw'
          )}
        </p>
        {selected?.kind === 'text' && (
          <OLFormGroup controlId="picture-editor-text">
            <OLFormLabel>{t('picture_editor_words')}</OLFormLabel>
            <OLFormControl
              ref={textRef as never}
              as="textarea"
              rows={2}
              maxLength={200}
              value={selected.text}
              onChange={event =>
                onMark({ ...selected, text: event.target.value }, 'text')
              }
            />
          </OLFormGroup>
        )}
        <Group title={t('picture_editor_colour')}>
          <div className="picture-editor-row">
            {(Object.keys(MARK_COLOURS) as MarkColour[]).map(colour => (
              <button
                key={colour}
                type="button"
                className="picture-editor-colour"
                aria-pressed={current.colour === colour}
                aria-label={t(`picture_editor_colour_${colour}`)}
                title={t(`picture_editor_colour_${colour}`)}
                onClick={() => setLook({ colour })}
              >
                <span style={{ backgroundColor: MARK_COLOURS[colour] }} />
              </button>
            ))}
          </div>
        </Group>
        <Group title={t('picture_editor_mark_size')}>
          <div className="picture-editor-row">
            {MARK_SIZES.map(size => (
              <button
                key={size}
                type="button"
                className="picture-editor-chip"
                aria-pressed={current.size === size}
                onClick={() => setLook({ size })}
              >
                {t(`picture_editor_size_${size}`)}
              </button>
            ))}
          </div>
        </Group>
        {edit.marks.length > 0 && (
          <Group title={t('picture_editor_marks')}>
            <ul className="picture-editor-marks">
              {edit.marks.map(mark => {
                const Icon = ICONS[mark.kind]
                return (
                  <li key={mark.id}>
                    <button
                      type="button"
                      aria-pressed={mark.id === selected?.id}
                      onClick={() => onSelect(mark)}
                    >
                      <Icon size={16} aria-hidden="true" />
                      <span>
                        {(mark.kind === 'text' && mark.text.trim()) ||
                          t(`picture_editor_mark_${mark.kind}`)}
                      </span>
                    </button>
                  </li>
                )
              })}
            </ul>
          </Group>
        )}
        {selected && (
          <OLButton variant="danger-ghost" size="sm" onClick={onDelete}>
            <Trash size={16} aria-hidden="true" /> {t('delete')}
          </OLButton>
        )}
      </>
    )
  }

  const full = regionSize(source, edit, edit.crop)
  const most = Math.max(full.width, full.height)
  const choices = [
    { name: 'full', longest: null as number | null },
    ...LENGTHS.filter(({ longest }) => longest < most),
  ]
  return (
    <>
      <fieldset className="picture-editor-sizes">
        <legend>{t('picture_editor_size')}</legend>
        {choices.map(({ name, longest }) => {
          const { width, height } = fitted(full, longest ?? Infinity)
          return (
            <label key={name}>
              <input
                type="radio"
                name="picture-editor-size"
                checked={
                  edit.longest === longest ||
                  (longest === null &&
                    !choices.some(choice => choice.longest === edit.longest))
                }
                onChange={() => onChange({ longest })}
              />
              <span>
                {t(`picture_editor_pixels_${name}`)}
                <small>
                  {width} × {height}
                </small>
              </span>
            </label>
          )
        })}
      </fieldset>
      <p className="picture-editor-hint">{t('picture_editor_size_text')}</p>
      <fieldset className="picture-editor-sizes">
        <legend>{t('picture_editor_format')}</legend>
        {(['jpg', 'png'] as const).map(format => (
          <label key={format}>
            <input
              type="radio"
              name="picture-editor-format"
              checked={edit.format === format}
              onChange={() => onChange({ format })}
            />
            <span>{t(`picture_editor_format_${format}`)}</span>
          </label>
        ))}
      </fieldset>
    </>
  )
})

export default EditPanel

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="picture-editor-group" role="group" aria-label={title}>
      <div className="picture-editor-title">{title}</div>
      {children}
    </div>
  )
}

function Slider({
  id,
  label,
  value,
  most,
  step = 1,
  unit = '',
  onChange,
}: {
  id: string
  label: string
  value: number
  most: number
  step?: number
  unit?: string
  onChange: (value: number) => void
}) {
  return (
    <div className="picture-editor-slider">
      <label htmlFor={id}>{label}</label>
      <output htmlFor={id}>
        {value}
        {unit}
      </output>
      <input
        id={id}
        type="range"
        min={-most}
        max={most}
        step={step}
        value={value}
        onChange={event => onChange(Number(event.target.value))}
        // back to the middle
        onDoubleClick={() => onChange(0)}
      />
    </div>
  )
}
