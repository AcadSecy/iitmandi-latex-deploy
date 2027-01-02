import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle, Copy, MagnifyingGlass } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import {
  filterNotes,
  insertionOf,
  listAsText,
  readNotes,
  removalOf,
  type Note,
} from '../notes'
import { verbatimsOf } from '../whole-document'
import { useOpenFile } from '../use-open-file'
import { useReport } from '../use-report'
import type { Loaded } from '../use-project-reader'
import AddNote from './add-note'
import NoteRow from './note-row'
import ReaderWindow, { EmptyState } from './reader-window'
import '../../stylesheets/todo-list.scss'

const MANY = 150

export default function TodoListModal({
  projectName,
  load,
  openPlace,
  onClose,
}: {
  projectName: string
  load: () => Promise<Loaded>
  openPlace: (place: Place) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const openFile = useOpenFile()
  const reader = useReport(load, ({ files, root }, pause, signal) =>
    readNotes(files, root, pause, signal)
  )
  const { state, busy, change, setMessage } = reader
  const [search, setSearch] = useState('')
  const [person, setPerson] = useState('')
  const [withHighlights, setWithHighlights] = useState(false)
  const [asking, setAsking] = useState<string | null>(null)
  const [doneCount, setDoneCount] = useState(0)
  const [showsAll, setShowsAll] = useState(false)

  const report = state.status === 'ready' ? state.report : null
  const highlights =
    report?.notes.filter(({ kind }) => kind === 'highlight').length ?? 0
  const notes = useMemo(
    () =>
      report?.notes.filter(
        ({ kind }) => withHighlights || kind !== 'highlight'
      ) ?? [],
    [report, withHighlights]
  )
  const people = useMemo(() => {
    const counts = new Map<string, number>()
    for (const { person } of notes) {
      if (person) counts.set(person, (counts.get(person) ?? 0) + 1)
    }
    return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  }, [notes])
  const whose = people.some(([name]) => name === person) ? person : ''
  const found = useMemo(
    () => filterNotes(notes, search, whose),
    [notes, search, whose]
  )
  const shown = showsAll ? found : found.slice(0, MANY)

  const groupOf = (note: Note) => {
    const { path, section, inPreamble, isOutside } = note
    const heading = isOutside
      ? t('todo_list_outside')
      : inPreamble
        ? t('todo_list_preamble')
        : section.join(' › ') || t('todo_list_beginning')
    return `${heading} (${path})`
  }
  const groups: { name: string; notes: Note[] }[] = []
  for (const note of shown) {
    const name = groupOf(note)
    if (groups.at(-1)?.name === name) groups.at(-1)!.notes.push(note)
    else groups.push({ name, notes: [note] })
  }

  const tick = async (note: Note) => {
    const before = report!.files.get(note.path)!
    setAsking(null)
    const isDone = await change(
      note.path,
      now => {
        const removal = removalOf(note, before, now)
        return removal && [removal]
      },
      note.kind === 'highlight'
        ? t('todo_list_unmarked')
        : t('todo_list_ticked', { note: note.text || t('todo_list_no_words') })
    )
    if (isDone) setDoneCount(count => count + 1)
  }

  const add = async (line: string) => {
    if (!openFile) return false
    const { view, path } = openFile
    return await change(
      path,
      now => {
        const insertion = insertionOf(
          now,
          view.state.selection.main.head,
          line,
          verbatimsOf(report!.files)
        )
        return insertion && [insertion]
      },
      t('todo_list_added', { file: path })
    )
  }

  const copy = async () => {
    const text = listAsText(
      found,
      t('todo_list_copy_title', { name: projectName, count: found.length }),
      groupOf,
      line => t('todo_list_line', { line }),
      t('todo_list_no_words')
    )
    try {
      await navigator.clipboard.writeText(text)
      setMessage({
        type: 'success',
        text: t('todo_list_copied', { count: found.length }),
      })
    } catch {
      setMessage({ type: 'error', text: t('todo_list_not_copied') })
    }
  }

  return (
    <ReaderWindow
      id="todo-list-modal"
      title={t('toolbox_todo_list')}
      reader={reader}
      onClose={onClose}
      actions={
        found.length > 0 && (
          <OLButton
            variant="secondary"
            leadingIcon={<Copy aria-hidden />}
            onClick={copy}
          >
            {t('todo_list_copy')}
          </OLButton>
        )
      }
    >
      {() => (
        <>
          <AddNote
            path={openFile?.path ?? null}
            people={people.map(([name]) => name)}
            busy={busy}
            onAdd={add}
          />
          {(notes.length > 0 || highlights > 0) && (
            <div className="todo-list-tools">
              <p className="todo-list-count" role="status">
                <strong>{t('todo_list_left', { count: notes.length })}</strong>
                {doneCount > 0 && (
                  <span>{t('todo_list_done_count', { count: doneCount })}</span>
                )}
              </p>
              {(notes.length > 3 || search) && (
                <OLFormControl
                  type="search"
                  aria-label={t('todo_list_search')}
                  placeholder={t('todo_list_search')}
                  prepend={<MagnifyingGlass aria-hidden />}
                  value={search}
                  onChange={event => setSearch(event.target.value)}
                />
              )}
              {people.length > 0 && (
                <div
                  className="project-reader-chips"
                  role="group"
                  aria-label={t('todo_list_whose')}
                >
                  <button
                    type="button"
                    aria-pressed={!whose}
                    onClick={() => setPerson('')}
                  >
                    {t('todo_list_everyone')}
                  </button>
                  {people.map(([name, count]) => (
                    <button
                      key={name}
                      type="button"
                      aria-pressed={whose === name}
                      onClick={() => setPerson(whose === name ? '' : name)}
                    >
                      {name} <span>{count}</span>
                    </button>
                  ))}
                </div>
              )}
              {highlights > 0 && (
                <OLFormCheckbox
                  id="todo-list-highlights"
                  label={t('todo_list_with_highlights', { count: highlights })}
                  checked={withHighlights}
                  onChange={event => setWithHighlights(event.target.checked)}
                />
              )}
            </div>
          )}
          {groups.map(({ name, notes }, index) => (
            <section key={`${name}|${index}`} className="todo-list-group">
              <h3>{name}</h3>
              <ul>
                {notes.map(note => (
                  <NoteRow
                    key={note.id}
                    note={note}
                    canEdit={openFile !== null}
                    isOpenFile={openFile?.path === note.path}
                    asks={asking === note.id}
                    busy={busy}
                    onTick={() =>
                      setAsking(asking === note.id ? null : note.id)
                    }
                    onConfirm={() => tick(note)}
                    onCancel={() => setAsking(null)}
                    onOpen={openPlace}
                  />
                ))}
              </ul>
            </section>
          ))}
          {shown.length < found.length && (
            <OLButton variant="link" onClick={() => setShowsAll(true)}>
              {t('todo_list_show_all', { count: found.length })}
            </OLButton>
          )}
          {notes.length === 0 ? (
            <EmptyState
              icon={<CheckCircle size={48} weight="duotone" aria-hidden />}
              title={
                doneCount > 0 ? t('todo_list_all_done') : t('todo_list_nothing')
              }
              text={
                doneCount > 0
                  ? t('todo_list_all_done_text')
                  : t('todo_list_nothing_text')
              }
            />
          ) : found.length === 0 ? (
            <p className="project-reader-note">{t('todo_list_no_match')}</p>
          ) : null}
        </>
      )}
    </ReaderWindow>
  )
}
