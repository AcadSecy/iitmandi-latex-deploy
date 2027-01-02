import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import Notification from '@/shared/components/notification'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import {
  addFile,
  draftName,
  freeNameAt,
} from '../../../../mail-merge/frontend/js/add-file'
import { readProject } from '../../../../revision-cards/frontend/js/cards'
import {
  Formula,
  LatexLine,
} from '../../../../revision-cards/frontend/js/components/latex-content'
import { useKindName } from '../../../../revision-cards/frontend/js/components/kind-name'
import { folderOf } from '../../../../revision-cards/frontend/js/notes-reader'
import {
  collectCrib,
  CRIB_SIZES,
  cribFile,
  CribItem,
  CribOptions,
  CribSize,
  CribTopic,
  itemName,
} from '../crib'
import type { TabProps } from '../tab-props'
import CribPaper, { PaperRef } from './crib-paper'

const SHEET = 'crib-sheet.tex'

/** One page for the exam with the chosen formulas and statements */
export default function CribTab({ files, main, actions, onMade }: TabProps) {
  const { t } = useTranslation()
  const { projectId, name: projectName } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const kindName = useKindName()
  const notes = useMemo(() => readProject(files, main), [files, main])
  const topics = useMemo(() => collectCrib(notes), [notes])
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        topics.flatMap(({ items }) =>
          items.filter(({ suggested }) => suggested).map(({ id }) => id)
        )
      )
  )
  const [options, setOptions] = useState<Omit<CribOptions, 'title'>>({
    columns: 4,
    fontSize: 7,
    landscape: true,
    headings: true,
  })
  const [fill, setFill] = useState<number | null>(null)
  const [tooMuch, setTooMuch] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const paper = useRef<PaperRef>(null)
  const folder = folderOf(main ?? '')
  const draft = useRef(draftName(SHEET))
  const name = freeNameAt(fileTreeData, folder, SHEET)

  const left = useMemo(
    () =>
      topics
        .map(topic => ({
          ...topic,
          items: topic.items.filter(({ id }) => chosen.has(id)),
        }))
        .filter(({ items }) => items.length > 0),
    [chosen, topics]
  )

  if (topics.length === 0) {
    return (
      <div className="study-notes-message" role="status">
        <p>{t('study_notes_no_crib')}</p>
      </div>
    )
  }

  const choose = (items: CribItem[], on: boolean) => {
    setTooMuch(false)
    setChosen(chosen => {
      const next = new Set(chosen)
      for (const { id } of items) {
        if (on) next.add(id)
        else next.delete(id)
      }
      return next
    })
  }
  const change = (changes: Partial<CribOptions>) => {
    setTooMuch(false)
    setOptions(options => ({ ...options, ...changes }))
  }
  const fit = () => {
    const size = paper.current?.largestSize()
    if (size) change({ fontSize: size })
    setTooMuch(!size)
  }

  const make = async () => {
    if (busy || chosen.size === 0) return
    setBusy(true)
    setFailed(false)
    try {
      const made = await addFile({
        projectId,
        root: fileTreeData,
        path: folder,
        wanted: SHEET,
        draft: draft.current,
        code: cribFile(
          notes,
          topics,
          chosen,
          { ...options, title: projectName },
          {
            made: t('study_notes_crib_comment'),
            rules: t('study_notes_crib_rules_comment'),
            kindName,
          }
        ),
      })
      onMade({
        path: folder + made,
        title: t('study_notes_file_made', { name: made }),
        notes: (
          <>
            <li>{t('study_notes_crib_made_size')}</li>
            <li>{t('study_notes_crib_made_rules')}</li>
            <li>{t('study_notes_notes_same')}</li>
          </>
        ),
      })
    } catch (error) {
      debugConsole.error(error)
      setFailed(true)
    } finally {
      setBusy(false)
    }
  }

  const percent = fill === null ? null : Math.round(fill * 100)
  const isOver = percent !== null && percent > 100

  return (
    <div className="study-notes-crib">
      <div className="study-notes-crib-side">
        <p className="study-notes-rules">{t('study_notes_crib_rules')}</p>
        {topics.map(topic => (
          <Topic
            key={topic.key}
            topic={topic}
            chosen={chosen}
            macros={notes.macros}
            onChoose={choose}
          />
        ))}
      </div>
      <div className="study-notes-crib-main">
        <div className="study-notes-bar">
          <OLFormGroup controlId="study-notes-columns">
            <OLFormLabel>{t('study_notes_columns')}</OLFormLabel>
            <OLFormSelect
              value={options.columns}
              onChange={event =>
                change({ columns: Number(event.target.value) as 3 | 4 })
              }
            >
              <option>3</option>
              <option>4</option>
            </OLFormSelect>
          </OLFormGroup>
          <OLFormGroup controlId="study-notes-size">
            <OLFormLabel>{t('study_notes_size')}</OLFormLabel>
            <OLFormSelect
              value={options.fontSize}
              onChange={event =>
                change({ fontSize: Number(event.target.value) as CribSize })
              }
            >
              {CRIB_SIZES.map(size => (
                <option key={size} value={size}>
                  {t('study_notes_points', { size })}
                </option>
              ))}
            </OLFormSelect>
          </OLFormGroup>
          <div>
            <OLFormCheckbox
              id="study-notes-landscape"
              checked={options.landscape}
              onChange={event => change({ landscape: event.target.checked })}
              label={t('study_notes_landscape')}
            />
            <OLFormCheckbox
              id="study-notes-crib-headings"
              checked={options.headings}
              onChange={event => change({ headings: event.target.checked })}
              label={t('study_notes_crib_headings')}
            />
          </div>
        </div>
        <div className="study-notes-gauge" data-over={isOver || undefined}>
          <div
            role="meter"
            aria-label={t('study_notes_gauge')}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, percent ?? 0)}
            aria-valuetext={t('study_notes_gauge_full', {
              percent: percent ?? 0,
            })}
          >
            <span style={{ width: `${Math.min(100, percent ?? 0)}%` }} />
          </div>
          <span role="status">
            {percent === null
              ? t('study_notes_gauge_measuring')
              : isOver
                ? t('study_notes_gauge_over', { percent: percent - 100 })
                : t('study_notes_gauge_full', { percent })}
          </span>
          <OLButton variant="secondary" size="sm" onClick={fit}>
            {t('study_notes_fit')}
          </OLButton>
        </div>
        {tooMuch && (
          <p className="study-notes-warning" role="alert">
            {t('study_notes_fit_failed')}
          </p>
        )}
        {failed && (
          <Notification type="error" content={t('study_notes_not_added')} />
        )}
        <CribPaper
          ref={paper}
          topics={left}
          macros={notes.macros}
          options={options}
          title={projectName}
          onFill={setFill}
        />
      </div>
      {actions(
        <>
          <span className="study-notes-count">
            {t('study_notes_crib_count', {
              count: left.reduce((sum, { items }) => sum + items.length, 0),
            })}
          </span>
          <OLButton
            variant="primary"
            disabled={left.length === 0}
            isLoading={busy}
            loadingLabel={t('study_notes_making')}
            onClick={make}
          >
            {t('study_notes_make', { name })}
          </OLButton>
        </>
      )}
    </div>
  )
}

function Topic({
  topic,
  chosen,
  macros,
  onChoose,
}: {
  topic: CribTopic
  chosen: ReadonlySet<string>
  macros: ReturnType<typeof readProject>['macros']
  onChoose: (items: CribItem[], on: boolean) => void
}) {
  const kindName = useKindName()
  const { heading, items, path, key } = topic
  const on = items.filter(({ id }) => chosen.has(id)).length
  const isSome = on > 0 && on < items.length
  const box = useRef<HTMLInputElement | null>(null)
  useEffect(() => {
    if (box.current) box.current.indeterminate = isSome
  }, [isSome])
  return (
    <fieldset className="study-notes-topic">
      <legend>
        <OLFormCheckbox
          id={`study-notes-topic-${key}`}
          checked={on === items.length}
          inputRef={box}
          onChange={() => onChoose(items, on < items.length)}
          label={
            heading ? (
              <LatexLine tex={heading} macros={macros[items[0].document]} />
            ) : (
              path
            )
          }
        />
      </legend>
      {items.map(item => {
        const [first] = item.pieces
        const name = itemName(item, kindName)
        const own = macros[item.document]
        return (
          <label key={item.id}>
            <input
              type="checkbox"
              checked={chosen.has(item.id)}
              onChange={event => onChoose([item], event.target.checked)}
            />
            <span>
              {name && (
                <strong>
                  <LatexLine tex={name} macros={own} />
                </strong>
              )}{' '}
              {first.type === 'text' ? (
                <LatexLine tex={first.tex} macros={own} />
              ) : (
                <Formula tex={first.tex} oneLine macros={own} />
              )}
            </span>
          </label>
        )
      })}
    </fieldset>
  )
}
