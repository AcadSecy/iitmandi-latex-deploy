import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, PencilSimpleLine } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { loadMathJax } from '@/features/mathjax/load-mathjax'
import type { DocumentMap, MapNode, Place } from '../read-document'
import type { GraphNode } from '../map-graph'
import ItemButton, { type Actions } from './item-button'
import KindIcon from './kind-icon'

const SHORT_LIST = 8

function Formula({ source }: { source: string }) {
  const ref = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)
  useEffect(() => {
    let gone = false
    setReady(false)
    const code = /&|\\\\/.test(source)
      ? `\\begin{aligned}${source}\\end{aligned}`
      : source
    loadMathJax()
      .then(async MathJax => {
        const element = ref.current
        if (gone || !element) return
        const math = await MathJax.tex2svgPromise(code, {
          ...MathJax.getMetricsFor(element, true),
          display: true,
        })
        // With a macro of the document that is not known here, the code says more
        if (gone || math.querySelector('[data-mml-node="merror"]')) return
        element.replaceChildren(math)
        setReady(true)
      })
      .catch(() => {})
    return () => {
      gone = true
    }
  }, [source])
  return (
    <div className="project-map-formula">
      <div ref={ref} hidden={!ready} />
      {!ready && <code>{source}</code>}
    </div>
  )
}

function Items({
  title,
  nodes,
  actions,
  note,
}: {
  title: string
  nodes: MapNode[]
  actions: Actions
  note?: (node: MapNode) => string
}) {
  const { t } = useTranslation()
  const [all, setAll] = useState(false)
  if (!nodes.length) return null
  const shown = all ? nodes : nodes.slice(0, SHORT_LIST)
  return (
    <section className="project-map-links">
      <h4>
        {title} <span className="project-map-count">{nodes.length}</span>
      </h4>
      <ul>
        {shown.map(node => (
          <li key={node.id}>
            <ItemButton node={node} actions={actions} note={note?.(node)} />
          </li>
        ))}
      </ul>
      {shown.length < nodes.length && (
        <OLButton variant="link" size="sm" onClick={() => setAll(true)}>
          {t('project_map_show_more', { count: nodes.length - shown.length })}
        </OLButton>
      )}
    </section>
  )
}

function CardHeader({
  children,
  onBack,
}: {
  children: ReactNode
  onBack: () => void
}) {
  const { t } = useTranslation()
  return (
    <div className="project-map-card-header">
      <button
        type="button"
        className="project-map-back"
        aria-label={t('back')}
        title={t('back')}
        onClick={onBack}
      >
        <ArrowLeft aria-hidden />
      </button>
      {children}
    </div>
  )
}

/** Everything the map knows about one item */
export function ItemCard({
  map,
  node,
  actions,
  openPlace,
  pictureOf,
  onBack,
}: {
  map: DocumentMap
  node: MapNode
  actions: Actions
  openPlace: (place: Place) => void
  pictureOf: (paths: string[]) => string | null
  onBack: () => void
}) {
  const { t } = useTranslation()
  const { names, colourOf } = actions
  const [broken, setBroken] = useState('')
  const picture = node.images.length ? pictureOf(node.images) : null

  const { inside, refersTo, mentionedBy, cites } = useMemo(() => {
    const byId = new Map(map.nodes.map(item => [item.id, item]))
    // A heading speaks for all that is below it
    const own = new Set([node.id])
    if (node.kind === 'section') {
      for (const item of map.nodes) {
        if (item.parent && own.has(item.parent)) own.add(item.id)
      }
    }
    const collect = (kind: 'refers' | 'cites', from: Set<string>) => {
      const found = new Set<MapNode>()
      for (const edge of map.edges) {
        if (edge.kind === kind && from.has(edge.from) && !own.has(edge.to)) {
          found.add(byId.get(edge.to)!)
        }
      }
      return [...found]
    }
    return {
      inside: map.nodes.filter(item => item.parent === node.id),
      refersTo: collect('refers', own),
      cites: collect('cites', own).sort((a, b) => b.mentions - a.mentions),
      mentionedBy: map.edges
        .filter(edge => edge.kind !== 'contains' && edge.to === node.id)
        .map(edge => byId.get(edge.from)!),
    }
  }, [map, node])

  const number = new Intl.NumberFormat()
  const title =
    node.kind === 'section' || node.kind === 'document'
      ? names.short(node)
      : names.detail(node) || names.short(node)
  const facts: [string, ReactNode][] = []
  if (node.kind === 'section' || node.kind === 'document') {
    facts.push([t('words'), number.format(node.allWords)])
  }
  if (node.kind === 'paper') {
    if (node.authors) facts.push([t('project_map_authors'), node.authors])
    if (node.year) facts.push([t('project_map_year'), node.year])
    facts.push([t('project_map_cited'), number.format(node.mentions)])
  } else if (node.kind !== 'document') {
    facts.push([t('project_map_mentioned'), number.format(node.mentions)])
  }
  if (node.labels.length) {
    facts.push([
      node.kind === 'paper' ? t('project_map_key') : t('project_map_label'),
      <code key="label">{node.labels.join(', ')}</code>,
    ])
  }
  if (node.place) {
    facts.push([t('project_map_file'), names.line(node)])
  }

  return (
    <article className="project-map-card">
      <CardHeader onBack={onBack}>
        <span className="project-map-card-kind">
          <KindIcon kind={node.kind} colour={colourOf(node)} />
          {node.kind === 'section' ||
          node.kind === 'document' ||
          node.kind === 'paper' ||
          node.kind === 'equation'
            ? names.kindOf(node)
            : names.short(node)}
        </span>
      </CardHeader>
      <h3 id="project-map-card-title">{title}</h3>
      {picture && broken !== picture && (
        <img
          className="project-map-picture"
          src={picture}
          alt=""
          onError={() => setBroken(picture)}
        />
      )}
      {node.kind === 'equation' && node.source && (
        <Formula source={node.source} />
      )}
      {node.kind === 'paper' && node.source === 'missing' && (
        <p className="project-map-warning">
          {t('project_map_paper_without_entry')}
        </p>
      )}
      <dl>
        {facts.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      {node.place && (
        <OLButton
          variant="primary"
          size="sm"
          className="project-map-open"
          leadingIcon={<PencilSimpleLine aria-hidden />}
          onClick={() => openPlace(node.place!)}
        >
          {t('project_map_open_in_editor')}
        </OLButton>
      )}
      <Items
        key={`${node.id}-by`}
        title={
          node.kind === 'paper'
            ? t('project_map_cited_in')
            : t('project_map_mentioned_in')
        }
        nodes={mentionedBy}
        actions={actions}
      />
      <Items
        key={`${node.id}-in`}
        title={t('project_map_contains')}
        nodes={inside}
        actions={actions}
      />
      <Items
        key={`${node.id}-to`}
        title={t('project_map_refers_to')}
        nodes={refersTo}
        actions={actions}
      />
      <Items
        key={`${node.id}-cites`}
        title={t('project_map_cites')}
        nodes={cites}
        actions={actions}
      />
    </article>
  )
}

/** One dot that stands for many items */
export function GroupCard({
  group,
  actions,
  onBack,
}: {
  group: GraphNode
  actions: Actions
  onBack: () => void
}) {
  const { t } = useTranslation()
  const { names } = actions
  return (
    <article className="project-map-card">
      <CardHeader onBack={onBack}>
        <span className="project-map-card-kind">
          <KindIcon
            kind={group.kind}
            colour={actions.colourOf(group.members[0])}
          />
          {names.group(group)}
        </span>
      </CardHeader>
      <h3 id="project-map-card-title">{names.group(group)}</h3>
      <p className="project-map-hint">{t('project_map_group_hint')}</p>
      <Items
        title={t('project_map_contains')}
        nodes={group.members}
        actions={actions}
      />
    </article>
  )
}
