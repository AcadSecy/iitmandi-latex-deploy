import { KeyboardEvent, useCallback, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import MaterialIcon from '@/shared/components/material-icon'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import { getHowTos, HowTo } from '../how-to'
import { search } from '../search'
import { getGroups } from '../tools'
import { ListedTool, useTools } from '../use-tools'
import { useToolboxMemory } from '../memory'
import ToolTile from './tool-tile'
import HowToCard from './how-to-card'
import '../../stylesheets/toolbox.scss'

const MAX_TOOLS = 6
const MAX_HOW_TOS = 5

// Everything below the title: in the rail, and in a dialog where the rail
// does not show
export default function ToolboxContent({
  onRun,
}: {
  /** Runs the tool in place of the toolbox, for a dialog that closes first */
  onRun?: (run: () => void) => void
}) {
  const { t } = useTranslation()
  const { tools, run } = useTools()
  const { favourites, used } = useToolboxMemory()
  const [input, setInput] = useState('')
  const root = useRef<HTMLDivElement>(null)
  const howTos = useMemo(() => getHowTos(t), [t])
  const groups = useMemo(() => getGroups(t), [t])

  const start = useCallback(
    (tool: ListedTool) => (onRun ? onRun(() => run(tool)) : run(tool)),
    [onRun, run]
  )

  const searching = input.trim() !== ''
  const found = useMemo(() => {
    // together, so that only what matches the most words shows
    const results = search<ListedTool | HowTo>([...tools, ...howTos], input)
    return {
      tools: results
        .filter((item): item is ListedTool => 'state' in item)
        .slice(0, MAX_TOOLS),
      howTos: results
        .filter((item): item is HowTo => !('state' in item))
        .slice(0, MAX_HOW_TOS),
    }
  }, [tools, howTos, input])

  const items = () =>
    Array.from(
      root.current?.querySelectorAll<HTMLElement>('[data-toolbox-item]') ?? []
    )

  const onSearchKey = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      items()[0]?.focus()
    } else if (event.key === 'Enter' && searching) {
      event.preventDefault()
      const first = found.tools[0]
      if (first?.state === 'ready') start(first)
    } else if (event.key === 'Escape' && input) {
      event.preventDefault()
      event.stopPropagation()
      setInput('')
    }
  }

  const onListKey = (event: KeyboardEvent) => {
    const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[
      event.key
    ]
    const all = items()
    const at = all.indexOf(event.target as HTMLElement)
    if (!move || at === -1) return
    event.preventDefault()
    if (at + move < 0) {
      root.current?.querySelector('input')?.focus()
    } else {
      all[at + move]?.focus()
    }
  }

  const tile = (tool: ListedTool) => (
    <ToolTile
      key={tool.id}
      tool={tool}
      favourite={favourites.includes(tool.id)}
      fresh={Boolean(tool.isNew) && !used.includes(tool.id)}
      onRun={start}
    />
  )

  const starred = favourites.flatMap(
    id => tools.find(tool => tool.id === id) ?? []
  )
  const sections = [
    { id: 'favourites', name: t('toolbox_favourites'), tools: starred },
    ...groups.map(({ id, name }) => ({
      id,
      name,
      tools: tools.filter(({ group }) => group === id),
    })),
  ].filter(section => section.tools.length > 0)

  return (
    <div className="toolbox-content" ref={root}>
      <div className="toolbox-search">
        <OLFormControl
          type="search"
          size="sm"
          value={input}
          placeholder={t('toolbox_search_placeholder')}
          aria-label={t('toolbox_search')}
          autoComplete="off"
          spellCheck={false}
          prepend={<MaterialIcon type="search" />}
          onChange={event => setInput(event.target.value)}
          onKeyDown={onSearchKey}
        />
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-static-element-interactions */}
      <div className="toolbox-list" onKeyDown={onListKey}>
        {searching ? (
          <>
            <p className="visually-hidden" role="status">
              {t('toolbox_results', {
                count: found.tools.length + found.howTos.length,
              })}
            </p>
            {found.tools.length > 0 && (
              <ul className="toolbox-tiles">{found.tools.map(tile)}</ul>
            )}
            {found.howTos.length > 0 && (
              <section aria-labelledby="toolbox-how">
                <h5 id="toolbox-how" className="toolbox-group-name">
                  {t('toolbox_how_heading')}
                </h5>
                <ul className="toolbox-hows">
                  {found.howTos.map(howTo => (
                    <HowToCard key={howTo.id} howTo={howTo} />
                  ))}
                </ul>
              </section>
            )}
            {found.tools.length + found.howTos.length === 0 && (
              <div className="toolbox-nothing">
                <p>{t('toolbox_nothing')}</p>
                <a href="/learn" target="_blank" rel="noopener noreferrer">
                  {t('toolbox_open_guide')}
                </a>
              </div>
            )}
          </>
        ) : (
          sections.map(section => (
            <section
              key={section.id}
              aria-labelledby={`toolbox-group-${section.id}`}
            >
              <h5
                id={`toolbox-group-${section.id}`}
                className="toolbox-group-name"
              >
                {section.name}
              </h5>
              <ul className="toolbox-tiles">{section.tools.map(tile)}</ul>
            </section>
          ))
        )}
      </div>
    </div>
  )
}
