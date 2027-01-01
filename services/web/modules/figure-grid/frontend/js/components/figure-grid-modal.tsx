import { FormEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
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
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import { debugConsole } from '@/utils/debugging'
import type { Folder } from '../../../../../types/folder'
import type { PreviewPath } from '../../../../../types/preview-path'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import {
  hasPackage,
  maskComments,
} from '../../../../page-setup/frontend/js/preamble'
import { readPageSize } from '../../../../table-fit/frontend/js/page-size'
import {
  captionProblem,
  flavourOf,
  Grid,
  gridCode,
  GridLayout,
  gridNeeds,
  isInSlide,
  labelsIn,
  LAYOUTS,
  MIN_SIZE,
  MOST_PICTURES,
  sizeOf,
  sizeThatFits,
  Sizing,
} from '../grid-code'
import {
  graphicsFolders,
  latexPath,
  Picture,
  picturesIn,
  readRatio,
} from '../pictures'
import ChosenPictures, { Chosen } from './chosen-pictures'
import PagePreview from './page-preview'
import PictureView from './picture-view'
import '../../stylesheets/figure-grid.scss'

const FORM_ID = 'figure-grid-form'
const SEARCH_FROM = 13

export type FigureGridModalProps = {
  files: Folder
  previewByPath: (path: string) => PreviewPath | null
  mainPath: string
  /** The text of the main file, or null when it is not known */
  main: string | null
  /** Whether the open file is the main file, which gets the packages */
  hasPreamble: boolean
  /** The other LaTeX files, whose labels are taken */
  otherTexts: string[]
  editor: { text: () => string; before: () => string }
  selection: string
  onInsert: (code: string, needs: PreambleNeeds) => void
  onCancel: () => void
}

const key = (layout: GridLayout) => layout.join('-')

/** Makes one figure out of two to six pictures of the project */
export default function FigureGridModal({
  files,
  previewByPath,
  mainPath,
  main,
  hasPreamble,
  otherTexts,
  editor,
  selection,
  onInsert,
  onCancel,
}: FigureGridModalProps) {
  const { t } = useTranslation()
  const { pictures, unusable } = useMemo(() => picturesIn(files), [files])
  const page = useMemo(() => readPageSize(main), [main])
  const flavour = useMemo(() => flavourOf(main), [main])
  const inSlide = useMemo(
    () => !page.beamer || isInSlide(maskComments(editor.before())),
    [editor, page]
  )
  const [chosen, setChosen] = useState<{ path: string; caption: string }[]>([])
  const [ratios, setRatios] = useState<Map<string, number>>(new Map())
  const [unknown, setUnknown] = useState<Set<string>>(new Set())
  const [filter, setFilter] = useState('')
  const [layoutKey, setLayoutKey] = useState<string | null>(null)
  const [sizing, setSizing] = useState<Sizing>('height')
  const [size, setSize] = useState<number | null>(null)
  const [across, setAcross] = useState<boolean | null>(null)
  const [caption, setCaption] = useState(() =>
    selection.length < 200 && !/[\\\n]/.test(selection) ? selection.trim() : ''
  )

  // somebody may delete a picture while the dialog is open
  const shown: Chosen[] = chosen.flatMap(({ path, caption }) => {
    const picture = pictures.find(picture => picture.path === path)
    return picture
      ? [{ picture, caption, url: previewByPath(path)?.url ?? null }]
      : []
  })
  const count = shown.length
  const layouts = LAYOUTS[count] ?? []
  const layout = layouts.find(layout => key(layout) === layoutKey) ??
    layouts[0] ?? [1]

  const onRatio = (path: string, ratio: number) =>
    setRatios(ratios =>
      ratios.get(path) === ratio ? ratios : new Map(ratios).set(path, ratio)
    )

  // the size of a PDF or EPS file is in the file
  const asked = useRef(new Set<string>())
  const abort = useRef<AbortController | null>(null)
  useEffect(() => {
    const controller = new AbortController()
    const paths = asked.current
    abort.current = controller
    return () => {
      controller.abort()
      paths.clear()
    }
  }, [])
  const measure = (picture: Picture, url: string | null) => {
    const { path, kind } = picture
    if (kind === 'image' || asked.current.has(path)) return
    asked.current.add(path)
    const mark = () => setUnknown(unknown => new Set(unknown).add(path))
    if (!url) {
      mark()
      return
    }
    readRatio(url, kind, abort.current?.signal).then(
      ratio => (ratio ? onRatio(path, ratio) : mark()),
      error => {
        if (abort.current?.signal.aborted) return
        debugConsole.error(error)
        mark()
      }
    )
  }

  const toggle = (picture: Picture) => {
    const { path } = picture
    if (chosen.some(item => item.path === path)) {
      setChosen(chosen => chosen.filter(item => item.path !== path))
    } else if (count < MOST_PICTURES && !picture.badName) {
      measure(picture, previewByPath(path)?.url ?? null)
      setChosen(chosen => [...chosen, { path, caption: '' }])
    }
  }

  const exists = useMemo(() => {
    const paths = new Set(pictures.map(({ path }) => path))
    return (path: string) => paths.has(path)
  }, [pictures])
  const folders = useMemo(
    () => (main === null ? [] : graphicsFolders(main, mainPath)),
    [main, mainPath]
  )
  const overBoth =
    page.twoColumns && (across ?? (Math.max(...layout) > 2 || count > 3))
  const grid: Grid = {
    pictures: shown.map(({ picture: { path }, caption }) => ({
      path: latexPath(path, mainPath, folders, exists),
      ratio: ratios.get(path) ?? 4 / 3,
      caption,
    })),
    layout,
    sizing,
    size,
    caption,
    across: overBoth,
  }
  const ready = count >= 2
  const percent = ready ? sizeOf(grid, page) : 100
  const fits = ready ? sizeThatFits(grid, page) : 100
  const wrong =
    captionProblem(caption) || shown.some(item => captionProblem(item.caption))

  const otherLabels = useMemo(
    () => otherTexts.flatMap(text => labelsIn(maskComments(text))),
    [otherTexts]
  )
  // the open file may have changed since the dialog opened
  const write = () =>
    gridCode(
      grid,
      page,
      flavour,
      new Set([...otherLabels, ...labelsIn(maskComments(editor.text()))])
    )
  const code = ready && !wrong ? write() : null

  const needs = gridNeeds(flavour)
  const packages = (needs.packages ?? [])
    .map(({ name }) => name)
    .filter(
      name =>
        !(page.beamer && name === 'graphicx') &&
        (main === null || !hasPackage(main, [name]))
    )

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (code) {
      onInsert(write(), {
        packages: packages.map(name => ({ name })),
      })
    }
  }

  const found = pictures.filter(({ path }) =>
    path.toLowerCase().includes(filter.trim().toLowerCase())
  )
  // new projects come with the logo, which nobody wants in such a figure
  const few =
    pictures.filter(({ name }) => !name.startsWith('iitmandi-logo')).length < 2
  const guessed = shown.filter(({ picture }) => unknown.has(picture.path))

  return (
    <OLModal
      show
      onHide={onCancel}
      size="lg"
      themed
      scrollable
      id="figure-grid-modal"
      dialogClassName="figure-grid-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#figure-grid-modal .figure-grid-picker input, .figure-grid-file'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_figure_grid')}</OLModalTitle>
      </OLModalHeader>
      {pictures.length === 0 ? (
        <>
          <OLModalBody className="figure-grid-body">
            <div className="figure-grid-empty">
              <EmptyDrawing />
              <h3>{t('figure_grid_empty')}</h3>
              <p>{t('figure_grid_empty_how')}</p>
              <UploadHelp />
              {unusable.length > 0 && <Unusable names={unusable} />}
            </div>
          </OLModalBody>
          <OLModalFooter>
            <OLButton variant="primary" onClick={onCancel}>
              {t('close')}
            </OLButton>
          </OLModalFooter>
        </>
      ) : (
        <>
          <OLModalBody className="figure-grid-body">
            <form
              id={FORM_ID}
              onSubmit={submit}
              noValidate
              className="figure-grid-columns"
            >
              <div>
                <fieldset className="figure-grid-picker">
                  <legend>{t('figure_grid_choose')}</legend>
                  {pictures.length >= SEARCH_FROM && (
                    <OLFormControl
                      type="search"
                      value={filter}
                      placeholder={t('figure_grid_search')}
                      aria-label={t('figure_grid_search')}
                      onChange={event => setFilter(event.target.value)}
                      onKeyDown={event => {
                        if (event.key === 'Enter') event.preventDefault()
                      }}
                    />
                  )}
                  <div className="figure-grid-files">
                    {found.map(picture => {
                      const place = shown.findIndex(
                        item => item.picture === picture
                      )
                      const full = place === -1 && count >= MOST_PICTURES
                      return (
                        <button
                          key={picture.path}
                          type="button"
                          className="figure-grid-file"
                          aria-pressed={place !== -1}
                          aria-disabled={full || picture.badName}
                          title={
                            picture.badName
                              ? t('figure_grid_bad_name')
                              : picture.path
                          }
                          onClick={() => toggle(picture)}
                        >
                          <span className="figure-grid-thumb">
                            <PictureView
                              picture={picture}
                              url={previewByPath(picture.path)?.url ?? null}
                              onRatio={onRatio}
                            />
                          </span>
                          <span className="figure-grid-name">
                            {picture.name}
                          </span>
                          {picture.badName && (
                            <span className="visually-hidden">
                              {t('figure_grid_bad_name')}
                            </span>
                          )}
                          {place !== -1 && (
                            <span
                              className="figure-grid-place"
                              aria-hidden="true"
                            >
                              {'abcdef'[place]}
                            </span>
                          )}
                        </button>
                      )
                    })}
                  </div>
                  {found.length === 0 && (
                    <p className="figure-grid-quiet">
                      {t('figure_grid_not_found')}
                    </p>
                  )}
                </fieldset>
                {count > 0 && (
                  <section aria-label={t('figure_grid_order')}>
                    <h3 className="figure-grid-heading">
                      {t('figure_grid_order')}
                    </h3>
                    <ChosenPictures
                      chosen={shown}
                      onRatio={onRatio}
                      onMove={(from, to) =>
                        setChosen(() => {
                          const next = shown.map(
                            ({ picture: { path }, caption }) => ({
                              path,
                              caption,
                            })
                          )
                          next.splice(to, 0, ...next.splice(from, 1))
                          return next
                        })
                      }
                      onRemove={index => toggle(shown[index].picture)}
                      onCaption={(index, caption) => {
                        const { path } = shown[index].picture
                        setChosen(chosen =>
                          chosen.map(item =>
                            item.path === path ? { ...item, caption } : item
                          )
                        )
                      }}
                    />
                  </section>
                )}
                {pictures.some(({ badName }) => badName) && (
                  <p className="figure-grid-quiet">
                    {t('figure_grid_bad_names')}
                  </p>
                )}
                {unusable.length > 0 && <Unusable names={unusable} />}
              </div>

              <div>
                {!inSlide && (
                  <p className="figure-grid-warning">
                    {t('figure_grid_no_slide')}
                  </p>
                )}
                {ready ? (
                  <>
                    <div className="figure-grid-controls">
                      <fieldset className="figure-grid-layouts">
                        <legend>{t('figure_grid_layout')}</legend>
                        {layouts.map(option => (
                          <label
                            key={key(option)}
                            data-selected={option === layout}
                            title={option.join(' + ')}
                          >
                            <input
                              type="radio"
                              name="figure-grid-layout"
                              value={key(option)}
                              checked={option === layout}
                              onChange={() => setLayoutKey(key(option))}
                              aria-label={t('figure_grid_rows', {
                                rows: option.join(', '),
                              })}
                            />
                            <LayoutIcon layout={option} />
                          </label>
                        ))}
                      </fieldset>
                      <OLToggleButtonGroup
                        type="radio"
                        name="figure-grid-sizing"
                        value={sizing}
                        onChange={(sizing: Sizing) => setSizing(sizing)}
                        aria-label={t('figure_grid_sizing')}
                      >
                        <OLToggleButton
                          variant="secondary"
                          id="figure-grid-height"
                          value="height"
                        >
                          {t('figure_grid_same_height')}
                        </OLToggleButton>
                        <OLToggleButton
                          variant="secondary"
                          id="figure-grid-width"
                          value="width"
                        >
                          {t('figure_grid_same_width')}
                        </OLToggleButton>
                      </OLToggleButtonGroup>
                    </div>
                    {page.twoColumns && (
                      <OLFormCheckbox
                        id="figure-grid-across"
                        label={t('figure_grid_across')}
                        checked={overBoth}
                        onChange={event => setAcross(event.target.checked)}
                      />
                    )}
                    <PagePreview
                      grid={grid}
                      shown={shown}
                      page={page}
                      size={percent}
                    />
                    <label
                      className="figure-grid-size"
                      htmlFor="figure-grid-size"
                    >
                      <span>{t('figure_grid_size', { size: percent })}</span>
                      <input
                        id="figure-grid-size"
                        type="range"
                        min={MIN_SIZE}
                        max={100}
                        step={5}
                        value={percent}
                        aria-valuetext={`${percent} %`}
                        onChange={event => setSize(Number(event.target.value))}
                      />
                    </label>
                    <div role="status">
                      {percent > fits && (
                        <p className="figure-grid-warning">
                          {t('figure_grid_too_high')}
                        </p>
                      )}
                      {guessed.length > 0 && (
                        <p className="figure-grid-quiet">
                          {t('figure_grid_guessed')}{' '}
                          {guessed
                            .map(({ picture }) => picture.name)
                            .join(', ')}
                        </p>
                      )}
                    </div>
                    <OLFormGroup controlId="figure-grid-caption">
                      <OLFormLabel>
                        {t('figure_grid_whole_caption')}
                      </OLFormLabel>
                      <OLFormControl
                        autoComplete="off"
                        value={caption}
                        isInvalid={captionProblem(caption)}
                        onChange={event => setCaption(event.target.value)}
                      />
                      {captionProblem(caption) && (
                        <OLFormFeedback type="invalid" className="d-block">
                          {t('figure_grid_math')}
                        </OLFormFeedback>
                      )}
                    </OLFormGroup>
                    {!hasPreamble && packages.length > 0 && (
                      <p className="figure-grid-quiet">
                        {t('figure_grid_main_needs')}{' '}
                        {packages.map(name => (
                          <code key={name}>{`\\usepackage{${name}} `}</code>
                        ))}
                      </p>
                    )}
                    {code && (
                      <details className="figure-grid-latex">
                        <summary>{t('latex_to_insert')}</summary>
                        <pre data-testid="figure-grid-code">
                          <code>{code}</code>
                        </pre>
                      </details>
                    )}
                  </>
                ) : (
                  <div className="figure-grid-start">
                    <EmptyDrawing />
                    <p role="status">
                      {count === 1
                        ? t('figure_grid_one_more')
                        : t('figure_grid_start')}
                    </p>
                    {few && (
                      <>
                        <p>{t('figure_grid_few')}</p>
                        <UploadHelp />
                      </>
                    )}
                  </div>
                )}
              </div>
            </form>
          </OLModalBody>
          <OLModalFooter>
            <OLButton variant="secondary" onClick={onCancel}>
              {t('cancel')}
            </OLButton>
            <OLButton
              variant="primary"
              type="submit"
              form={FORM_ID}
              disabled={!code}
            >
              {t('insert')}
            </OLButton>
          </OLModalFooter>
        </>
      )}
    </OLModal>
  )
}

function UploadHelp() {
  const { t } = useTranslation()
  return (
    <ul>
      <li>{t('figure_grid_empty_upload')}</li>
      <li>{t('figure_grid_empty_drag')}</li>
      <li>{t('figure_grid_empty_paste')}</li>
    </ul>
  )
}

function Unusable({ names }: { names: string[] }) {
  const { t } = useTranslation()
  return (
    <p className="figure-grid-quiet">
      {t('figure_grid_unusable')} {names.slice(0, 3).join(', ')}
      {names.length > 3 && ' …'}
    </p>
  )
}

function LayoutIcon({ layout }: { layout: GridLayout }) {
  const height = 26 / layout.length
  return (
    <svg viewBox="0 0 40 30" aria-hidden="true">
      {layout.flatMap((count, row) =>
        Array.from({ length: count }, (_, i) => (
          <rect
            key={`${row}-${i}`}
            x={2 + (36 / count) * i + 0.8}
            y={2 + height * row + 0.8}
            width={36 / count - 1.6}
            height={height - 1.6}
            rx={1}
          />
        ))
      )}
    </svg>
  )
}

/** Two pictures on a page */
function EmptyDrawing() {
  return (
    <svg
      className="figure-grid-drawing"
      viewBox="0 0 120 80"
      aria-hidden="true"
    >
      <rect x="14" y="4" width="92" height="72" rx="3" className="paper" />
      <rect x="22" y="12" width="76" height="3" />
      <rect x="22" y="18" width="60" height="3" />
      <rect x="22" y="27" width="36" height="27" className="picture" />
      <rect x="62" y="27" width="36" height="27" className="picture" />
      <path
        d="M24 52l9-12 6 7 5-5 12 10zM64 52l7-9 7 9zM76 52l9-14 11 14z"
        className="hill"
      />
      <rect x="32" y="58" width="16" height="2" />
      <rect x="72" y="58" width="16" height="2" />
      <rect x="22" y="66" width="76" height="3" />
    </svg>
  )
}
