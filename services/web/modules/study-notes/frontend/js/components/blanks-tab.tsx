import { useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Shuffle } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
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
import { folderOf } from '../../../../revision-cards/frontend/js/notes-reader'
import { plainText } from '../../../../revision-cards/frontend/js/latex-text'
import type { Macro } from '../../../../revision-cards/frontend/js/macros'
import {
  Formula,
  LatexLine,
} from '../../../../revision-cards/frontend/js/components/latex-content'
import {
  Blank,
  BlankKind,
  blanksFile,
  findBlanks,
  partsOf,
  wholeNotes,
} from '../blanks'
import type { TabProps } from '../tab-props'

/** How many rows are drawn at first; formulas take time */
const ROWS = 120
const KINDS: BlankKind[] = ['term', 'word', 'formula']

/** A copy of the notes in which the chosen words are lines to fill in */
export default function BlanksTab({ files, main, actions, onMade }: TabProps) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const notes = useMemo(() => wholeNotes(files, main), [files, main])
  const blanks = useMemo(() => (notes ? findBlanks(notes) : []), [notes])
  const parts = useMemo(() => (notes ? partsOf(notes) : []), [notes])
  const [partIndex, setPartIndex] = useState(-1)
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => {
    const good = blanks.filter(({ suggested }) => suggested)
    return new Set((good.length > 0 ? good : blanks).map(({ id }) => id))
  })
  const [shown, setShown] = useState(ROWS)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  const part = parts[partIndex] ?? null
  const here = useMemo(
    () =>
      part
        ? blanks.filter(
            ({ ranges: [range] }) =>
              range.from >= part.from && range.to <= part.to
          )
        : blanks,
    [blanks, part]
  )
  const wanted = `${(main ?? 'notes').replace(/^.*\/|\.[^.]*$/g, '')}-blanks.tex`
  const folder = folderOf(main ?? '')
  const draft = useRef(draftName(wanted))
  const name = freeNameAt(fileTreeData, folder, wanted)
  const count = here.filter(({ id }) => chosen.has(id)).length

  if (!notes || blanks.length === 0) {
    return (
      <div className="study-notes-message" role="status">
        <p>{notes ? t('study_notes_no_blanks') : t('study_notes_no_main')}</p>
      </div>
    )
  }

  const choose = (some: Blank[], on: (blank: Blank) => boolean) => {
    setChosen(chosen => {
      const next = new Set(chosen)
      for (const blank of some) {
        if (on(blank)) next.add(blank.id)
        else next.delete(blank.id)
      }
      return next
    })
  }
  const kindNames: Record<BlankKind, string> = {
    term: t('study_notes_kind_term'),
    word: t('study_notes_kind_word'),
    formula: t('study_notes_kind_formula'),
  }

  const make = async () => {
    if (busy || count === 0) return
    setBusy(true)
    setFailed(false)
    try {
      const made = await addFile({
        projectId,
        root: fileTreeData,
        path: folder,
        wanted,
        draft: draft.current,
        code: blanksFile(
          notes,
          here.filter(({ id }) => chosen.has(id)),
          part,
          {
            answers: t('study_notes_answers'),
            made: t('study_notes_blanks_comment', { name: main }),
            show: t('study_notes_blanks_show_comment'),
          }
        ),
      })
      onMade({
        path: folder + made,
        title: t('study_notes_file_made', { name: made }),
        notes: (
          <>
            <li>{t('study_notes_blanks_made_print')}</li>
            <li>{t('study_notes_blanks_made_show')}</li>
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

  return (
    <div className="study-notes-blanks">
      <p className="study-notes-lead">{t('study_notes_blanks_help')}</p>
      <div className="study-notes-bar">
        {parts.length > 0 && (
          <OLFormGroup controlId="study-notes-part">
            <OLFormLabel>{t('study_notes_part')}</OLFormLabel>
            <OLFormSelect
              value={partIndex}
              onChange={event => {
                setPartIndex(Number(event.target.value))
                setShown(ROWS)
              }}
            >
              <option value={-1}>{t('study_notes_part_all')}</option>
              {parts.map(({ title }, index) => (
                <option key={index} value={index}>
                  {plainText(title, notes.macros)}
                </option>
              ))}
            </OLFormSelect>
          </OLFormGroup>
        )}
        <div
          className="study-notes-chips"
          role="group"
          aria-label={t('study_notes_kinds')}
        >
          {KINDS.map(kind => {
            const some = here.filter(blank => blank.kind === kind)
            if (some.length === 0) return null
            const on = some.filter(({ id }) => chosen.has(id)).length
            return (
              <button
                key={kind}
                type="button"
                aria-pressed={
                  on === 0 ? false : on === some.length ? true : 'mixed'
                }
                onClick={() => choose(some, () => on < some.length)}
              >
                {kindNames[kind]}
                <span>
                  {t('study_notes_of', { count: on, total: some.length })}
                </span>
              </button>
            )
          })}
          <button
            type="button"
            onClick={() => choose(here, () => Math.random() < 0.5)}
          >
            <Shuffle size={18} aria-hidden />
            {t('study_notes_any_half')}
          </button>
        </div>
      </div>
      {failed && (
        <Notification type="error" content={t('study_notes_not_added')} />
      )}
      <ul className="study-notes-list">
        {here.slice(0, shown).map((blank, index) => (
          <BlankRow
            key={blank.id}
            blank={blank}
            heading={
              blank.heading !== here[index - 1]?.heading ? blank.heading : ''
            }
            macros={notes.macros}
            on={chosen.has(blank.id)}
            onChange={on => choose([blank], () => on)}
          />
        ))}
      </ul>
      {here.length > shown && (
        <OLButton
          variant="secondary"
          onClick={() => setShown(shown => shown + ROWS)}
        >
          {t('study_notes_more', { count: here.length - shown })}
        </OLButton>
      )}
      {actions(
        <>
          <span className="study-notes-count" role="status">
            {t('study_notes_blanks_count', { count })}
          </span>
          <OLButton
            variant="primary"
            disabled={count === 0}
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

function BlankRow({
  blank,
  heading,
  macros,
  on,
  onChange,
}: {
  blank: Blank
  heading: string
  macros: Macro[]
  on: boolean
  onChange: (on: boolean) => void
}) {
  const { t } = useTranslation()
  const { id, before, after, answer, isMath, kind } = blank
  return (
    <>
      {heading && (
        <li className="study-notes-heading">
          <LatexLine tex={heading} macros={macros} />
        </li>
      )}
      <li>
        <label>
          <input
            type="checkbox"
            id={`study-notes-blank-${id}`}
            checked={on}
            onChange={event => onChange(event.target.checked)}
          />
          {isMath ? (
            <span>
              {before && <Formula tex={before} macros={macros} />}{' '}
              <span className="study-notes-gap">
                <Formula tex={answer} macros={macros} />
              </span>
            </span>
          ) : (
            <span>
              {kind === 'term' && (
                <span className="study-notes-quiet">
                  {t('study_notes_name')}{' '}
                </span>
              )}
              <LatexLine tex={before} macros={macros} />
              {/\s$/.test(before) && ' '}
              <span className="study-notes-gap">
                <LatexLine tex={answer} macros={macros} />
              </span>
              {/^\s/.test(after) && ' '}
              <LatexLine tex={after} macros={macros} />
            </span>
          )}
        </label>
      </li>
    </>
  )
}
