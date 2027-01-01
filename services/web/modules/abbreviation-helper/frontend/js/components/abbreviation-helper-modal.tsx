import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, FilePlus, TextT } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import { usePermissionsContext } from '@/features/ide-react/context/permissions-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import { freePlace } from '../../../../editor-toolbox/frontend/js/free-place'
import { preambleChanges } from '../../../../editor-toolbox/frontend/js/preamble-needs'
import { blockInsertion } from '../../../../insert-plot/frontend/js/block-insertion'
import { addFile, draftName } from '../../../../mail-merge/frontend/js/add-file'
import { hasPackage } from '../../../../page-setup/frontend/js/preamble'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import ReaderWindow, {
  EmptyState,
} from '../../../../todo-list/frontend/js/components/reader-window'
import { useOpenFile } from '../../../../todo-list/frontend/js/use-open-file'
import type { Loaded } from '../../../../todo-list/frontend/js/use-project-reader'
import { useReport } from '../../../../todo-list/frontend/js/use-report'
import { PROBLEMS, type Abbreviation, type Problem } from '../abbreviations'
import { FILES, listCode, shapeOf, type Kind, type Row } from '../make-lists'
import { explanationOf, readReport } from '../read-report'
import { loadTyped, saveTyped, type Typed } from '../remembered'
import AbbreviationRow from './abbreviation-row'
import SymbolRow from './symbol-row'
import '../../stylesheets/abbreviation-helper.scss'

const TABS: Kind[] = ['abbreviations', 'symbols']
const QUIET: Problem[] = ['fine', 'package', 'known']
const folderOf = (path: string) => path.slice(0, path.lastIndexOf('/') + 1)

export default function AbbreviationHelperModal({
  load,
  openPlace,
  onClose,
}: {
  load: () => Promise<Loaded>
  openPlace: (place: Place) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { write, trackedWrite } = usePermissionsContext()
  const { projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const openFile = useOpenFile()
  const reader = useReport(load, ({ files, root }, pause, signal) =>
    readReport(files, root, pause, signal)
  )
  const { state, busy, change, update, setMessage } = reader
  const report = state.status === 'ready' ? state.report : null
  const [tab, setTab] = useState<Kind>('abbreviations')
  const [typed, setTyped] = useState<Typed>(() => loadTyped(projectId))
  const [withHeading, setWithHeading] = useState(true)
  const [adding, setAdding] = useState(false)
  const [newFile, setNewFile] = useState<{ kind: Kind; name: string } | null>(
    null
  )
  const draft = useRef('')
  const newFileBox = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // the next step is at the top, and the button was at the foot
    newFileBox.current?.scrollIntoView?.({ block: 'center' })
  }, [newFile])

  const remember = (next: Typed) => {
    setTyped(next)
    saveTyped(projectId, next)
  }
  const idOf = (kind: Kind, short: string) => `${kind}:${short}`
  const longOf = ({ short, long }: Abbreviation) =>
    typed.abbreviations[short] ?? long
  const isOut = (kind: Kind, short: string) =>
    typed.out.includes(idOf(kind, short))
  const putOut = (kind: Kind, short: string, isIn: boolean) => {
    const id = idOf(kind, short)
    const out = typed.out.filter(other => other !== id)
    remember({ ...typed, out: isIn ? out : [...out, id] })
  }

  const abbreviations = report?.abbreviations ?? []
  const symbols = report?.symbols ?? []
  const rows: Row[] =
    tab === 'abbreviations'
      ? abbreviations
          .filter(({ short }) => !isOut(tab, short))
          .map(item => ({ short: item.short, meaning: longOf(item) }))
      : symbols
          .filter(({ tex }) => !isOut(tab, tex))
          .map(({ tex, meaning, unit }) => ({
            short: tex,
            meaning,
            unit,
            ...typed.symbols[tex],
          }))
  const listed = rows.filter(({ meaning }) => meaning.trim())
  const without = rows.length - listed.length

  const main = report?.files.get(report.rootPath) ?? ''
  const shape = useMemo(() => shapeOf(main), [main])
  const { code, needs } = listCode(tab, listed, shape, withHeading)
  const missingPackages = (needs.packages ?? [])
    .map(({ name }) => name)
    .filter(name => !hasPackage(main, [name]))
  const isMainOpen = openFile !== null && openFile.path === report?.rootPath

  /** Writes a block at the cursor, and what it needs into the preamble */
  const putAtCursor = async (block: string, success: string) => {
    if (!openFile) return false
    const { view, path } = openFile
    let end = 0
    const isDone = await change(
      path,
      now => {
        const packages = preambleChanges(now, needs)
        const { changes, cursor } = blockInsertion(
          now,
          freePlace(view.state, view.state.selection.main.head),
          block,
          packages,
          true
        )
        end = cursor
        // the block first: the editor scrolls to the first change
        return [changes.at(-1)!, ...changes.slice(0, -1)]
      },
      success
    )
    // the next one goes below it
    if (isDone && end <= view.state.doc.length) {
      view.dispatch({ selection: { anchor: end } })
    }
    return isDone
  }

  const packageWords =
    missingPackages.length > 0 && !isMainOpen
      ? ` ${t('abbr_packages', {
          file: report?.rootPath,
          code: missingPackages.map(name => `\\usepackage{${name}}`).join(' '),
        })}`
      : ''

  const addAsFile = async () => {
    if (!report || adding) return
    setAdding(true)
    setMessage(null)
    const wanted = FILES[tab]
    const folder = folderOf(report.rootPath)
    draft.current ||= draftName(wanted)
    try {
      const name = await addFile({
        projectId,
        root: fileTreeData,
        path: folder,
        wanted,
        draft: draft.current,
        code: `${code}\n`,
      })
      draft.current = ''
      await update(new Map(report.files).set(folder + name, `${code}\n`))
      setNewFile({ kind: tab, name })
      setMessage({
        type: 'success',
        text: t('abbr_file_added', { name }) + packageWords,
      })
    } catch (error) {
      debugConsole.error(error)
      setMessage({ type: 'error', text: t('abbr_file_not_added') })
    }
    setAdding(false)
  }

  const explain = (item: Abbreviation) => {
    const long = longOf(item).trim()
    const before = report!.files.get(item.first.path)!
    change(
      item.first.path,
      now => {
        const explanation = explanationOf(item, long, before, now)
        return explanation && [explanation]
      },
      t('abbr_explained_now', { short: item.short, file: item.first.path })
    )
  }

  const groupNames: Record<Problem, { name: string; about: string }> = {
    missing: { name: t('abbr_missing'), about: t('abbr_missing_text') },
    late: { name: t('abbr_late'), about: t('abbr_late_text') },
    twice: { name: t('abbr_twice'), about: t('abbr_twice_text') },
    unused: { name: t('abbr_unused'), about: t('abbr_unused_text') },
    abstract: { name: t('abbr_abstract'), about: t('abbr_abstract_text') },
    fine: { name: t('abbr_fine'), about: t('abbr_fine_text') },
    package: { name: t('abbr_package'), about: t('abbr_package_text') },
    known: { name: t('abbr_known'), about: t('abbr_known_text') },
  }
  const toLookAt = abbreviations.filter(
    ({ problem }) => !QUIET.includes(problem)
  ).length

  const renderGroup = (problem: Problem) => {
    const items = abbreviations.filter(item => item.problem === problem)
    if (!items.length) return null
    const { name, about } = groupNames[problem]
    const title = (
      <>
        {name} <span className="abbr-count">{items.length}</span>
      </>
    )
    const list = (
      <ul>
        {items.map(item => (
          <AbbreviationRow
            key={item.short}
            item={item}
            long={longOf(item)}
            isIn={!isOut('abbreviations', item.short)}
            canChange={trackedWrite && !busy}
            onLong={long =>
              remember({
                ...typed,
                abbreviations: { ...typed.abbreviations, [item.short]: long },
              })
            }
            onIn={isIn => putOut('abbreviations', item.short, isIn)}
            onExplain={() => explain(item)}
            onOpen={openPlace}
          />
        ))}
      </ul>
    )
    return QUIET.includes(problem) ? (
      <details key={problem} className="abbr-group">
        <summary>{title}</summary>
        <p>{about}</p>
        {list}
      </details>
    ) : (
      <section key={problem} className="abbr-group" data-problem={problem}>
        <h3>{title}</h3>
        <p>{about}</p>
        {list}
      </section>
    )
  }

  const renderAbbreviations = () =>
    abbreviations.length === 0 ? (
      <EmptyState
        icon={<TextT size={48} weight="duotone" aria-hidden />}
        title={t('abbr_none')}
        text={t('abbr_none_text')}
      />
    ) : (
      <>
        <div className="abbr-result" data-clear={!toLookAt || undefined}>
          {toLookAt === 0 && (
            <CheckCircle size={32} weight="duotone" aria-hidden />
          )}
          <p>
            <strong>
              {toLookAt === 0
                ? t('abbr_clear')
                : t('abbr_look', { count: toLookAt })}
            </strong>{' '}
            {t('abbr_found', { count: abbreviations.length })}
          </p>
        </div>
        {PROBLEMS.map(renderGroup)}
      </>
    )

  const renderSymbols = () =>
    symbols.length === 0 ? (
      <EmptyState
        title={t('abbr_no_symbols')}
        text={t('abbr_no_symbols_text')}
      />
    ) : (
      <>
        <div className="abbr-result" data-clear={!without || undefined}>
          {without === 0 && (
            <CheckCircle size={32} weight="duotone" aria-hidden />
          )}
          <p>
            <strong>
              {without === 0
                ? t('abbr_symbols_clear')
                : t('abbr_symbols_left', { count: without })}
            </strong>{' '}
            {t('abbr_symbols_text')}
          </p>
        </div>
        <ul>
          {symbols.map(symbol => (
            <SymbolRow
              key={symbol.tex}
              symbol={symbol}
              meaning={typed.symbols[symbol.tex]?.meaning ?? symbol.meaning}
              unit={typed.symbols[symbol.tex]?.unit ?? symbol.unit}
              isIn={!isOut('symbols', symbol.tex)}
              onChange={change =>
                remember({
                  ...typed,
                  symbols: {
                    ...typed.symbols,
                    [symbol.tex]: { ...typed.symbols[symbol.tex], ...change },
                  },
                })
              }
              onIn={isIn => putOut('symbols', symbol.tex, isIn)}
              onOpen={openPlace}
            />
          ))}
        </ul>
      </>
    )

  const renderCode = (): ReactNode =>
    listed.length > 0 && (
      <details className="abbr-code">
        <summary>{t('abbr_code', { count: listed.length })}</summary>
        {without > 0 && <p>{t('abbr_without', { count: without })}</p>}
        {shape.heading && (
          <OLFormCheckbox
            id="abbr-heading"
            label={t('abbr_heading')}
            checked={withHeading}
            onChange={event => setWithHeading(event.target.checked)}
          />
        )}
        <pre>{code}</pre>
        {missingPackages.length > 0 && (
          <p>
            {isMainOpen
              ? t('abbr_packages_added', { list: missingPackages.join(', ') })
              : packageWords}
          </p>
        )}
      </details>
    )

  const names = {
    abbreviations: t('abbr_tab_abbreviations'),
    symbols: t('abbr_tab_symbols'),
  }
  const choose = (next: Kind) => {
    setTab(next)
    setMessage(null)
    draft.current = ''
  }
  const onTabKey = (event: KeyboardEvent) => {
    if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
    event.preventDefault()
    const next = TABS[1 - TABS.indexOf(tab)]
    choose(next)
    document.getElementById(`abbr-tab-${next}`)?.focus()
  }
  const inputLine = newFile && `\\input{${newFile.name.replace(/\.tex$/, '')}}`

  return (
    <ReaderWindow
      id="abbreviation-helper-modal"
      title={t('toolbox_abbreviation_helper')}
      reader={reader}
      onClose={onClose}
      tabs={
        report && (
          <div
            className="project-reader-tabs"
            role="tablist"
            aria-label={t('toolbox_abbreviation_helper')}
          >
            {TABS.map(id => (
              <button
                key={id}
                type="button"
                role="tab"
                id={`abbr-tab-${id}`}
                aria-selected={tab === id}
                aria-controls="abbr-panel"
                tabIndex={tab === id ? 0 : -1}
                onClick={() => choose(id)}
                onKeyDown={onTabKey}
              >
                {names[id]}
              </button>
            ))}
          </div>
        )
      }
      actions={
        listed.length > 0 && (
          <>
            {write && (
              <OLButton
                variant="secondary"
                leadingIcon={<FilePlus aria-hidden />}
                disabled={busy || adding}
                onClick={addAsFile}
              >
                {t('abbr_add_file')}
              </OLButton>
            )}
            {openFile && (
              <OLButton
                variant="primary"
                disabled={busy || adding}
                onClick={() =>
                  putAtCursor(
                    code,
                    t('abbr_list_added', { file: openFile.path }) + packageWords
                  )
                }
              >
                {t('abbr_at_cursor')}
              </OLButton>
            )}
          </>
        )
      }
    >
      {() =>
        report === null ? (
          <EmptyState title={t('abbr_no_main')} text={t('abbr_no_main_text')} />
        ) : (
          <div
            id="abbr-panel"
            role="tabpanel"
            aria-labelledby={`abbr-tab-${tab}`}
            className="abbr-panel"
          >
            {newFile?.kind === tab && inputLine && (
              <div className="abbr-new-file" ref={newFileBox}>
                <p>{t('abbr_input_text')}</p>
                <code>{inputLine}</code>
                {openFile && (
                  <OLButton
                    variant="secondary"
                    size="sm"
                    disabled={busy}
                    onClick={async () => {
                      const isDone = await putAtCursor(
                        inputLine,
                        t('abbr_input_added', { file: openFile.path }) +
                          packageWords
                      )
                      if (isDone) setNewFile(null)
                    }}
                  >
                    {t('abbr_input_at_cursor')}
                  </OLButton>
                )}
              </div>
            )}
            {tab === 'abbreviations' ? renderAbbreviations() : renderSymbols()}
            {renderCode()}
          </div>
        )
      }
    </ReaderWindow>
  )
}
