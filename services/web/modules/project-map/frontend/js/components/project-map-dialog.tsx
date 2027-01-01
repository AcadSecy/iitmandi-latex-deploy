import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  CaretDown,
  CaretUp,
  DownloadSimple,
  MagnifyingGlass,
  MapTrifold,
  X,
} from '@phosphor-icons/react'
import getMeta from '@/utils/meta'
import { debugConsole } from '@/utils/debugging'
import LoadingSpinner from '@/shared/components/loading-spinner'
import Notification from '@/shared/components/notification'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import { OLModal, OLModalTitle } from '@/shared/components/ol/ol-modal'
import {
  OLDropdown,
  OLDropdownItem,
  OLDropdownMenu,
  OLDropdownToggle,
} from '@/shared/components/ol/ol-dropdown-menu'
import { ITEM_KINDS, buildGraph, type ItemKind } from '../map-graph'
import { chapterColour, type MapColours } from '../map-drawing'
import { brightAround, search } from '../map-focus'
import { findInsights } from '../map-insights'
import { MapLayout } from '../map-layout'
import {
  pictureAsPng,
  pictureAsSvg,
  pictureName,
  type Picture,
} from '../map-picture'
import type { DocumentMap, Kind, MapNode, Place } from '../read-document'
import { useNames } from '../use-names'
import ChaptersView from './chapters-view'
import InsightsPanel, { countFindings } from './insights-panel'
import { GroupCard, ItemCard } from './item-card'
import ItemButton, { type Actions } from './item-button'
import KindIcon from './kind-icon'
import ListView from './list-view'
import MapView from './map-view'
import '../../stylesheets/project-map.scss'

type View = 'map' | 'chapters' | 'list'
const VIEWS: View[] = ['map', 'chapters', 'list']
const FOUND_LIST = 60

/** The colours of the theme, as a canvas needs them */
function readColours(element: HTMLElement): MapColours {
  const style = getComputedStyle(element)
  const context = document.createElement('canvas').getContext('2d')
  const read = (name: string, otherwise: string) => {
    const value = style.getPropertyValue(name).trim()
    if (!value || !context) return otherwise
    context.fillStyle = otherwise
    context.fillStyle = value
    return String(context.fillStyle)
  }
  return {
    background: read('--project-map-background', '#ffffff'),
    text: read('--content-primary-themed', '#1b222c'),
    muted: read('--project-map-muted', '#677283'),
    line: read('--border-divider-themed', '#e7e9ee'),
    accent: read('--bg-accent-01', '#2b5cc7'),
    danger: read('--content-danger-themed', '#b83a33'),
    chapters: Array.from({ length: 8 }, (_, i) =>
      read(`--project-map-chapter-${i + 1}`, '#2b5cc7')
    ),
  }
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10000)
}

export type ProjectMapDialogProps = {
  projectName: string
  theme: string
  load: (signal?: AbortSignal) => Promise<DocumentMap>
  openPlace: (place: Place) => void
  pictureOf: (paths: string[]) => string | null
  onClose: () => void
}

export default function ProjectMapDialog({
  projectName,
  theme,
  load,
  openPlace,
  pictureOf,
  onClose,
}: ProjectMapDialogProps) {
  const { t } = useTranslation()
  const names = useNames()
  const rootRef = useRef<HTMLDivElement>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  const layoutRef = useRef<MapLayout | null>(null)

  const [map, setMap] = useState<DocumentMap | null>(null)
  const [failed, setFailed] = useState(false)
  const [view, setView] = useState<View>('map')
  const [hidden, setHidden] = useState<ReadonlySet<Kind>>(new Set())
  const [query, setQuery] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [colours, setColours] = useState<MapColours | null>(null)
  const [saveFailed, setSaveFailed] = useState(false)
  const [isNarrow] = useState(
    () => window.matchMedia?.('(max-width: 767px)')?.matches ?? false
  )
  const [panelOpen, setPanelOpen] = useState(!isNarrow)
  const [still] = useState(
    () =>
      window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false
  )

  // Read once for each time that it is opened
  const loadRef = useRef(load)
  const [attempt, setAttempt] = useState(1)
  useEffect(() => {
    const controller = new AbortController()
    setFailed(false)
    loadRef.current(controller.signal).then(
      result => {
        if (!controller.signal.aborted) setMap(result)
      },
      error => {
        if (controller.signal.aborted) return
        debugConsole.error(error)
        setFailed(true)
      }
    )
    return () => {
      controller.abort()
    }
  }, [attempt])

  useLayoutEffect(() => {
    if (rootRef.current) setColours(readColours(rootRef.current))
  }, [theme])

  const counts = useMemo(() => {
    const result = new Map<Kind, number>()
    for (const node of map?.nodes ?? []) {
      result.set(node.kind, (result.get(node.kind) ?? 0) + 1)
    }
    return result
  }, [map])
  const present = ITEM_KINDS.filter(kind => counts.get(kind))
  const shownKinds = useMemo(
    () => new Set<Kind>(ITEM_KINDS.filter(kind => !hidden.has(kind))),
    [hidden]
  )

  const insights = useMemo(() => map && findInsights(map), [map])
  const byId = useMemo(
    () => new Map(map?.nodes.map(node => [node.id, node])),
    [map]
  )

  // ------------------------------------------------------------- the graph

  const stage = useMemo(() => {
    if (!map || !colours) return null
    const graph = buildGraph(map, shownKinds)
    const box = rootRef.current?.getBoundingClientRect()
    const aspect = box?.height ? box.width / box.height : 1.5
    const layout = new MapLayout(
      graph,
      layoutRef.current?.positions(),
      Math.min(1.7, Math.max(0.6, aspect))
    )
    layoutRef.current = layout
    return { graph, layout }
    // The theme does not move anything
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, shownKinds, colours === null])

  const font = useMemo(
    () => getComputedStyle(document.body).fontFamily || 'sans-serif',
    []
  )
  const data = useMemo(
    () => stage && colours && { ...stage, colours, font, label: names.inMap },
    [colours, font, names, stage]
  )

  const lateQuery = useDeferredValue(query)
  const found = useMemo(
    () => (map ? search(map, lateQuery, names.kindOf) : null),
    [lateQuery, map, names]
  )
  const foundIds = useMemo(
    () => found && new Set(found.map(node => node.id)),
    [found]
  )

  const selected = selectedId?.startsWith('group:')
    ? (stage?.graph.nodes.findIndex(node => node.id === selectedId) ?? -1)
    : (stage?.graph.shownAs.get(selectedId ?? '') ?? -1)
  const selectedNode = selectedId ? byId.get(selectedId) : undefined
  const selectedGroup =
    !selectedNode && selected >= 0 ? stage?.graph.nodes[selected] : undefined

  const { bright, core } = useMemo(() => {
    const nothing = { bright: null, core: new Set<number>() }
    if (!stage) return nothing
    // The whole document is everything
    if (selected > 0) return brightAround(stage.graph, selected)
    if (found) {
      return {
        bright: new Set(
          found.flatMap(node => stage.graph.shownAs.get(node.id) ?? [])
        ),
        core: nothing.core,
      }
    }
    return nothing
  }, [found, selected, stage])

  // --------------------------------------------------------------- choosing

  const select = useCallback((id: string | null) => {
    setSelectedId(id)
    if (id) setPanelOpen(true)
    panelRef.current?.scrollTo?.({ top: 0 })
  }, [])

  const back = useCallback(() => {
    select(null)
    // The button that had the focus goes away
    panelRef.current?.focus()
  }, [select])

  const colourOf = useCallback(
    (node: MapNode) => {
      if (!colours || !map) return ''
      if (node.kind === 'document') return colours.text
      if (node.kind === 'paper') {
        const shown = stage?.graph.shownAs.get(node.id)
        return chapterColour(
          colours,
          shown == null ? -1 : stage!.graph.nodes[shown].chapter
        )
      }
      return chapterColour(colours, map.chapters.indexOf(node.chapter ?? ''))
    },
    [colours, map, stage]
  )
  const actions: Actions = useMemo(
    () => ({ names, colourOf, select, selectedId }),
    [colourOf, names, select, selectedId]
  )

  const toggleKind = (kind: Kind) =>
    setHidden(before => {
      const next = new Set(before)
      if (!next.delete(kind)) next.add(kind)
      return next
    })

  const escape = (event: Event | KeyboardEvent) => {
    // First what is open inside, then the dialog itself
    if (!selectedId && !query) return
    event.preventDefault()
    if (selectedId) back()
    else setQuery('')
  }

  const changeTab = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = VIEWS[(VIEWS.indexOf(view) + step + 3) % 3]
    setView(next)
    document.getElementById(`project-map-tab-${next}`)?.focus()
  }

  // ------------------------------------------------------------ the picture

  const title = map?.title || projectName || t('project_map')
  const save = async (type: 'png' | 'svg') => {
    if (!data || !map) return
    setSaveFailed(false)
    try {
      data.layout.finish()
      const picture: Picture = {
        graph: data.graph,
        points: data.layout,
        colours: data.colours,
        font,
        title,
        summary: names.summary(map),
        chapters: map.chapters.map(id => names.short(byId.get(id)!)),
        kinds: present
          .filter(kind => !hidden.has(kind))
          .map(kind => ({ kind, name: names.plural[kind] })),
        credit: t('project_map_made_with', {
          appName: getMeta('ol-ExposedSettings')?.appName ?? '',
        }),
        label: names.inMap,
      }
      const blob =
        type === 'svg' ? pictureAsSvg(picture) : await pictureAsPng(picture)
      download(blob, `${pictureName(title)}.${type}`)
    } catch (error) {
      debugConsole.error(error)
      setSaveFailed(true)
    }
  }

  const tabNames: Record<View, string> = {
    map: t('project_map_view_map'),
    chapters: t('project_map_view_chapters'),
    list: t('project_map_view_list'),
  }
  const isEmpty = map != null && map.nodes.length === 1
  const findings = insights ? countFindings(insights) : 0

  return (
    <OLModal
      show
      themed
      fullscreen
      animation={!still}
      onHide={onClose}
      onEscapeKeyDown={escape}
      id="project-map-modal"
      className="project-map-modal"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.getElementById('project-map-tab-map') ?? undefined
      }
    >
      <div className="project-map" ref={rootRef}>
        <header className="project-map-header">
          <div className="project-map-title">
            <OLModalTitle>{t('project_map')}</OLModalTitle>
            <p>
              {map && !isEmpty ? `${title} · ${names.summary(map)}` : title}
            </p>
          </div>
          <div
            className="project-map-tabs"
            role="tablist"
            aria-label={t('project_map_views')}
          >
            {VIEWS.map(id => (
              <button
                key={id}
                id={`project-map-tab-${id}`}
                type="button"
                role="tab"
                aria-selected={view === id}
                aria-controls="project-map-main"
                tabIndex={view === id ? 0 : -1}
                onClick={() => setView(id)}
                onKeyDown={changeTab}
              >
                {tabNames[id]}
              </button>
            ))}
          </div>
          <div className="project-map-tools">
            <OLFormControl
              type="search"
              size="sm"
              value={query}
              aria-label={t('project_map_search')}
              placeholder={t('project_map_search')}
              prepend={<MagnifyingGlass aria-hidden />}
              disabled={!map || isEmpty}
              onChange={event => {
                setQuery(event.target.value)
                setSelectedId(null)
                if (event.target.value && !isNarrow) setPanelOpen(true)
              }}
            />
            <OLDropdown align="end">
              <OLDropdownToggle
                id="project-map-save"
                variant="secondary"
                size="sm"
                disabled={!map || isEmpty}
              >
                <DownloadSimple aria-hidden />
                <span className="project-map-save-text">
                  {t('project_map_save_picture')}
                </span>
              </OLDropdownToggle>
              <OLDropdownMenu>
                <OLDropdownItem
                  as="button"
                  onClick={() => save('png')}
                  description={t('project_map_png_hint')}
                >
                  PNG
                </OLDropdownItem>
                <OLDropdownItem
                  as="button"
                  onClick={() => save('svg')}
                  description={t('project_map_svg_hint')}
                >
                  SVG
                </OLDropdownItem>
              </OLDropdownMenu>
            </OLDropdown>
            <button
              type="button"
              className="project-map-close"
              aria-label={t('close_dialog')}
              title={t('close')}
              onClick={onClose}
            >
              <X aria-hidden size={20} />
            </button>
          </div>
        </header>

        {map && !isEmpty && view !== 'chapters' && (
          <div
            className="project-map-kinds"
            role="group"
            aria-label={t('project_map_show_kinds')}
          >
            {present.map(kind => (
              <button
                key={kind}
                type="button"
                className="project-map-kind"
                aria-pressed={!hidden.has(kind)}
                onClick={() => toggleKind(kind)}
              >
                <KindIcon kind={kind} />
                {names.plural[kind as ItemKind]}{' '}
                <span className="project-map-count">{counts.get(kind)}</span>
              </button>
            ))}
          </div>
        )}
        {saveFailed && (
          <div className="project-map-message">
            <Notification
              type="error"
              content={t('project_map_save_failed')}
              isDismissible
              onDismiss={() => setSaveFailed(false)}
            />
          </div>
        )}

        <div className="project-map-body">
          <main
            id="project-map-main"
            className={`project-map-main view-${view}`}
            role="tabpanel"
            aria-labelledby={`project-map-tab-${view}`}
          >
            {failed ? (
              <div className="project-map-message">
                <Notification
                  type="error"
                  content={t('project_map_load_failed')}
                  action={
                    <OLButton
                      variant="secondary"
                      size="sm"
                      onClick={() => setAttempt(attempt + 1)}
                    >
                      {t('project_map_try_again')}
                    </OLButton>
                  }
                />
              </div>
            ) : !map || !data ? (
              <div className="project-map-loading">
                <LoadingSpinner loadingText={t('project_map_reading')} />
              </div>
            ) : isEmpty ? (
              <EmptyMap />
            ) : view === 'map' ? (
              <>
                <MapView
                  data={data}
                  bright={bright}
                  core={core}
                  selected={selected}
                  still={still}
                  description={names.summary(map)}
                  onSelect={index =>
                    select(index < 0 ? null : stage!.graph.nodes[index].id)
                  }
                  onOpen={() => {
                    if (selectedNode?.place) openPlace(selectedNode.place)
                  }}
                />
                {map.nodes.length < 6 && (
                  <p className="project-map-small-hint">
                    {t('project_map_grows')}
                  </p>
                )}
              </>
            ) : view === 'chapters' ? (
              <ChaptersView map={map} actions={actions} />
            ) : (
              <ListView
                map={map}
                shownKinds={shownKinds}
                found={foundIds}
                actions={actions}
              />
            )}
          </main>

          {map && insights && !isEmpty && (
            <aside
              className={`project-map-panel${panelOpen ? ' is-open' : ''}`}
              aria-label={t('project_map_details')}
            >
              <button
                type="button"
                className="project-map-panel-toggle"
                aria-expanded={panelOpen}
                aria-controls="project-map-panel-content"
                onClick={() => setPanelOpen(!panelOpen)}
              >
                <span>
                  {selectedNode
                    ? names.short(selectedNode)
                    : t('project_map_findings')}
                </span>
                {!selectedNode && findings > 0 && (
                  <span className="project-map-count">{findings}</span>
                )}
                {panelOpen ? (
                  <CaretDown aria-hidden />
                ) : (
                  <CaretUp aria-hidden />
                )}
              </button>
              <div
                id="project-map-panel-content"
                className="project-map-panel-content"
                ref={panelRef}
                tabIndex={-1}
              >
                {selectedNode ? (
                  <>
                    <ItemCard
                      map={map}
                      node={selectedNode}
                      actions={actions}
                      openPlace={openPlace}
                      pictureOf={pictureOf}
                      onBack={back}
                    />
                    {view !== 'map' && selected >= 0 && (
                      <OLButton
                        variant="secondary"
                        size="sm"
                        leadingIcon={<MapTrifold aria-hidden />}
                        onClick={() => setView('map')}
                      >
                        {t('project_map_show_on_map')}
                      </OLButton>
                    )}
                  </>
                ) : selectedGroup ? (
                  <GroupCard
                    group={selectedGroup}
                    actions={actions}
                    onBack={back}
                  />
                ) : found ? (
                  <div className="project-map-found">
                    <h3>{t('project_map_found', { count: found.length })}</h3>
                    {found.length === 0 && (
                      <p className="project-map-hint">
                        {t('project_map_nothing_found')}
                      </p>
                    )}
                    <ul>
                      {found.slice(0, FOUND_LIST).map(node => (
                        <li key={node.id}>
                          <ItemButton node={node} actions={actions} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <InsightsPanel
                    map={map}
                    insights={insights}
                    actions={actions}
                    openPlace={openPlace}
                  />
                )}
              </div>
            </aside>
          )}
        </div>
        <div className="visually-hidden" role="status">
          {selectedNode
            ? names.long(selectedNode)
            : selectedGroup
              ? names.group(selectedGroup)
              : found
                ? t('project_map_found', { count: found.length })
                : map
                  ? t('project_map_ready')
                  : t('project_map_reading')}
        </div>
      </div>
    </OLModal>
  )
}

function EmptyMap() {
  const { t } = useTranslation()
  return (
    <div className="project-map-empty">
      <svg viewBox="0 0 320 170" aria-hidden="true">
        <g className="lines">
          <path d="M160 85L70 60M160 85l95-30M160 85l20 60M70 60L35 30M70 60L32 88M255 55l38-26M255 55l35 40M180 145l45 5M70 60q90-60 185-5" />
        </g>
        <circle cx="160" cy="85" r="15" />
        <circle className="one" cx="70" cy="60" r="18" />
        <circle className="one" cx="35" cy="30" r="8" />
        <rect className="one" x="24" y="80" width="15" height="15" rx="2" />
        <circle className="two" cx="255" cy="55" r="20" />
        <circle className="two" cx="293" cy="29" r="8" />
        <path className="two" d="M290 85l10 10-10 10-10-10z" />
        <circle className="three" cx="180" cy="145" r="13" />
        <circle className="three" cx="226" cy="150" r="7" />
      </svg>
      <h3>{t('project_map_empty')}</h3>
      <p>{t('project_map_empty_hint')}</p>
      <pre>{`\\chapter{Introduction}\n\\section{Background}`}</pre>
    </div>
  )
}
