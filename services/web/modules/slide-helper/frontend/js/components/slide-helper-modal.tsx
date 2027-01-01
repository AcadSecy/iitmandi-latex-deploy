import {
  KeyboardEvent,
  useCallback,
  useDeferredValue,
  useMemo,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowSquareOut,
  ProjectorScreenChart,
  Warning,
} from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import type { PreambleNeeds } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import {
  graphicsFolders,
  latexPath,
  picturesIn,
} from '../../../../figure-grid/frontend/js/pictures'
import { hasPackage } from '../../../../page-setup/frontend/js/preamble'
import { plainText } from '../../../../project-map/frontend/js/latex-scan'
import type { Deck } from '../deck'
import { withHindi } from '../hindi'
import {
  emptyFields,
  Fields,
  LayoutId,
  LAYOUTS,
  shownFields,
  slideCode,
} from '../layouts'
import LayoutForm from './layout-form'
import LayoutPicture from './layout-picture'
import SlideCheck from './slide-check'
import SlideView from './slide-view'
import '../../stylesheets/slide-helper.scss'

const SLIDES_MAKER_COMMAND = 'slides-from-report'

type Tab = 'layouts' | 'check'
// where the person was, until the page is loaded again
let lastTab: Tab = 'layouts'
let lastLayout: LayoutId = 'points'

export default function SlideHelperModal({
  deck,
  after,
  main,
  mainPath,
  hasPreamble,
  onInsert,
  onClose,
}: {
  /** Null when the document is not a set of slides */
  deck: Deck | null
  /** The slide that the new one comes after */
  after: { number: number; title: string } | null
  main: string
  mainPath: string
  /** Whether the open file gets the packages */
  hasPreamble: boolean
  onInsert: (code: string, needs: PreambleNeeds) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [tab, setTab] = useState<Tab>(lastTab)

  return (
    <OLModal
      show
      themed
      size="lg"
      scrollable
      onHide={onClose}
      id="slide-helper-modal"
      dialogClassName={deck ? 'slide-helper-dialog' : undefined}
      fullscreen={deck ? 'md-down' : undefined}
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#slide-helper-modal .slide-helper-shelf input:checked'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_slide_layout')}</OLModalTitle>
      </OLModalHeader>
      {deck ? (
        <DeckTools
          tabs={
            <OLToggleButtonGroup
              type="radio"
              name="slide-helper-tab"
              value={tab}
              onChange={(tab: Tab) => {
                lastTab = tab
                setTab(tab)
              }}
              aria-label={t('slide_helper_what')}
            >
              <OLToggleButton
                variant="secondary"
                id="slide-helper-tab-layouts"
                value="layouts"
              >
                {t('slide_helper_new')}
              </OLToggleButton>
              <OLToggleButton
                variant="secondary"
                id="slide-helper-tab-check"
                value="check"
              >
                {t('slide_helper_check')}
              </OLToggleButton>
            </OLToggleButtonGroup>
          }
          isCheck={tab === 'check'}
          deck={deck}
          after={after}
          main={main}
          mainPath={mainPath}
          hasPreamble={hasPreamble}
          onInsert={onInsert}
          onClose={onClose}
        />
      ) : (
        <NoSlides onClose={onClose} />
      )}
    </OLModal>
  )
}

function DeckTools({
  tabs,
  isCheck,
  deck,
  after,
  main,
  mainPath,
  hasPreamble,
  onInsert,
  onClose,
}: {
  tabs: React.ReactNode
  isCheck: boolean
  deck: Deck
  after: { number: number; title: string } | null
  main: string
  mainPath: string
  hasPreamble: boolean
  onInsert: (code: string, needs: PreambleNeeds) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { fileTreeData } = useFileTreeData()
  const { previewByPath } = useFileTreePathContext()
  const [layout, setLayout] = useState<LayoutId>(lastLayout)
  const [fields, setFields] = useState<Fields>(emptyFields)
  const [isStrict, setStrict] = useState(false)
  const [fits, setFits] = useState(true)
  const names: Record<LayoutId, string> = {
    points: t('slide_helper_layout_points'),
    columns: t('slide_helper_layout_columns'),
    'picture-left': t('slide_helper_layout_picture_left'),
    'picture-right': t('slide_helper_layout_picture_right'),
    picture: t('slide_helper_layout_picture'),
    statement: t('slide_helper_layout_statement'),
    table: t('slide_helper_layout_table'),
    quote: t('slide_helper_layout_quote'),
    equation: t('slide_helper_layout_equation'),
    code: t('slide_helper_layout_code'),
    steps: t('slide_helper_layout_steps'),
    section: t('slide_helper_layout_section'),
    thanks: t('slide_helper_layout_thanks'),
  }

  const pictures = useMemo(() => {
    const found = (
      fileTreeData ? picturesIn(fileTreeData).pictures : []
    ).filter(({ badName }) => !badName)
    const paths = new Set(found.map(({ path }) => path))
    const folders = graphicsFolders(main, mainPath)
    return found.map(picture => ({
      ...picture,
      code: latexPath(picture.path, mainPath, folders, path => paths.has(path)),
    }))
  }, [fileTreeData, main, mainPath])
  const picture = pictures.find(({ code }) => code === fields.picture)
  const pictureUrl =
    picture?.kind === 'image'
      ? (previewByPath(picture.path)?.url ?? null)
      : null

  const shown = useDeferredValue(fields)
  const result = useMemo(
    () => slideCode(layout, shown, deck),
    [deck, layout, shown]
  )
  const view = useMemo(() => shownFields(layout, shown), [layout, shown])
  const missing = (result.needs.packages ?? [])
    .map(({ name }) => name)
    // beamer loads graphicx itself
    .filter(name => name !== 'graphicx' && !hasPackage(main, [name]))
  const printed = useMemo(
    () => withHindi(result.code, main),
    [main, result.code]
  )
  const preamble = [
    ...missing.map(name => `\\usepackage{${name}}`),
    ...printed.lines,
  ].join('\n')
  const onFit = useCallback((fits: boolean) => setFits(fits), [])

  const choose = (id: LayoutId) => {
    lastLayout = id
    setLayout(id)
    setFits(true)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault()
      insert()
    }
  }
  const insert = () => {
    const { code, needs, problems } = slideCode(layout, fields, deck)
    if (problems.length > 0) {
      setStrict(true)
      window.setTimeout(() =>
        document
          .querySelector<HTMLElement>(
            `#slide-helper-modal [data-field="${problems[0].field}"] :is(input, textarea)`
          )
          ?.focus()
      )
      return
    }
    onInsert(withHindi(code, main).code, {
      packages: (needs.packages ?? []).filter(
        ({ name }) => name !== 'graphicx'
      ),
    })
  }

  if (isCheck) {
    return (
      <>
        <OLModalBody tabIndex={-1} className="slide-helper" data-check>
          <div className="slide-helper-tabs">{tabs}</div>
          <SlideCheck mainPath={mainPath} onClose={onClose} />
        </OLModalBody>
        <OLModalFooter>
          <OLButton variant="secondary" onClick={onClose}>
            {t('close')}
          </OLButton>
        </OLModalFooter>
      </>
    )
  }

  const title = after && plainText(after.title, 50)
  return (
    <>
      <OLModalBody tabIndex={-1} className="slide-helper">
        <div className="slide-helper-tabs">{tabs}</div>
        <div className="slide-helper-main">
          <div
            className="slide-helper-shelf"
            role="radiogroup"
            aria-label={t('slide_helper_layouts')}
          >
            {LAYOUTS.map(id => (
              <label key={id} data-selected={id === layout || undefined}>
                <input
                  type="radio"
                  name="slide-helper-layout"
                  value={id}
                  checked={id === layout}
                  onChange={() => choose(id)}
                />
                <LayoutPicture layout={id} look={deck.theme} />
                <span>{names[id]}</span>
              </label>
            ))}
          </div>
          {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions */}
          <form
            className="slide-helper-form"
            onSubmit={event => {
              event.preventDefault()
              insert()
            }}
            onKeyDown={onKeyDown}
          >
            <LayoutForm
              layout={layout}
              fields={fields}
              problems={result.problems}
              pictures={pictures}
              isStrict={isStrict}
              onChange={change =>
                setFields(fields => ({ ...fields, ...change }))
              }
            />
            <button type="submit" hidden aria-hidden="true" tabIndex={-1} />
          </form>
          <div className="slide-helper-preview">
            <section aria-label={t('slide_helper_preview')}>
              <SlideView
                layout={layout}
                fields={view}
                deck={deck}
                pictureUrl={pictureUrl}
                pictureName={picture?.name ?? t('slide_helper_your_picture')}
                onFit={onFit}
              />
            </section>
            <div role="status">
              {!fits && (
                <p className="slide-helper-too-much">
                  <Warning aria-hidden weight="fill" />
                  {t('slide_helper_too_much')}
                </p>
              )}
              {layout === 'steps' && (
                <p className="slide-helper-hint">
                  {t('slide_helper_steps_help')}
                </p>
              )}
              {layout === 'section' && deck.hasSectionSlides && (
                <p className="slide-helper-hint">
                  {t('slide_helper_section_help')}
                </p>
              )}
            </div>
            {!hasPreamble && preamble && (
              <div className="slide-helper-needs">
                <p>{t('slide_helper_main_needs')}</p>
                <pre>{preamble}</pre>
                <CopyToClipboard
                  content={preamble}
                  tooltipId="slide-helper-copy"
                  kind="text"
                />
              </div>
            )}
            <details className="slide-helper-latex">
              <summary>{t('latex_to_insert')}</summary>
              <pre data-testid="slide-helper-code">{printed.code}</pre>
            </details>
          </div>
        </div>
      </OLModalBody>
      <OLModalFooter>
        <span className="slide-helper-where">
          {after
            ? title
              ? t('slide_helper_after_title', { number: after.number, title })
              : t('slide_helper_after', { number: after.number })
            : t('slide_helper_first')}
        </span>
        <OLButton variant="secondary" onClick={onClose}>
          {t('cancel')}
        </OLButton>
        <OLButton variant="primary" onClick={insert}>
          {t('slide_helper_insert')}
        </OLButton>
      </OLModalFooter>
    </>
  )
}

/** For a report or a paper: slides can be made from it */
function NoSlides({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { registry } = useCommandRegistry()
  const maker = registry.get(SLIDES_MAKER_COMMAND)
  return (
    <>
      <OLModalBody tabIndex={-1}>
        <div className="slide-helper-message">
          <ProjectorScreenChart size={48} weight="duotone" aria-hidden />
          <h3>{t('slide_helper_not_slides')}</h3>
          <p>{t('slide_helper_not_slides_help')}</p>
          {maker && (
            <p>
              {t('slide_helper_maker', { name: t('toolbox_slides_maker') })}
            </p>
          )}
        </div>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onClose}>
          {t('close')}
        </OLButton>
        {maker && !maker.disabled && (
          <OLButton
            variant="primary"
            leadingIcon={<ArrowSquareOut aria-hidden />}
            onClick={() => {
              onClose()
              maker.handler?.({ location: 'toolbox' })
            }}
          >
            {t('toolbox_slides_maker')}
          </OLButton>
        )}
      </OLModalFooter>
    </>
  )
}
