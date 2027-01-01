import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { noteLine, WORDS } from '../notes'

/** A new note for the line of the cursor */
export default function AddNote({
  path,
  people,
  busy,
  onAdd,
}: {
  /** the file that is open in the editor, or null */
  path: string | null
  people: string[]
  busy: boolean
  onAdd: (line: string) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const id = useId()
  const [word, setWord] = useState<string>(WORDS[0])
  const [person, setPerson] = useState('')
  const [text, setText] = useState('')
  if (!path) {
    return <p className="project-reader-note">{t('todo_list_add_open')}</p>
  }
  const add = async (event: FormEvent) => {
    event.preventDefault()
    if (!text.trim() || busy) return
    if (await onAdd(noteLine(word, person, text))) setText('')
  }
  return (
    <form className="todo-list-add" onSubmit={add}>
      <OLFormSelect
        aria-label={t('todo_list_add_word')}
        value={word}
        onChange={event => setWord(event.target.value)}
      >
        {WORDS.map(word => (
          <option key={word}>{word}</option>
        ))}
      </OLFormSelect>
      <OLFormControl
        className="todo-list-add-person"
        aria-label={t('todo_list_add_person')}
        placeholder={t('todo_list_add_person')}
        value={person}
        list={`${id}-people`}
        maxLength={40}
        onChange={event => setPerson(event.target.value)}
      />
      <datalist id={`${id}-people`}>
        {people.map(person => (
          <option key={person} value={person} />
        ))}
      </datalist>
      <OLFormControl
        className="todo-list-add-text"
        aria-label={t('todo_list_add_text')}
        aria-describedby={`${id}-where`}
        placeholder={t('todo_list_add_text')}
        value={text}
        maxLength={500}
        onChange={event => setText(event.target.value)}
      />
      <OLButton
        type="submit"
        variant="primary"
        disabled={!text.trim() || busy}
        leadingIcon={<Plus aria-hidden />}
      >
        {t('todo_list_add')}
      </OLButton>
      <p id={`${id}-where`}>{t('todo_list_add_where', { file: path })}</p>
    </form>
  )
}
