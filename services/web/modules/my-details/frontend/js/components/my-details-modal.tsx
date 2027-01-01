import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Text } from '@codemirror/state'
import { ArrowRight, CheckCircle, FileText, Trash } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import Notification from '@/shared/components/notification'
import { debugConsole } from '@/utils/debugging'
import {
  clearDetails,
  DETAILS,
  isEmpty,
  loadDetails,
  MAX_LENGTH,
  needsOtherFont,
  noDetails,
  saveDetails,
  tidy,
  type Detail,
  type Details,
} from '../details'
import { fillIn, findPlaces, toLatex, type Place } from '../find-places'
import '../../stylesheets/my-details.scss'

type Message = 'cleared' | 'changed' | 'filled'

export type MyDetailsModalProps = {
  userId: string
  /** offered as the name until something is typed */
  accountName: string
  fileName: string
  /** the text of the open file as it is now */
  text: Text
  cursor: { from: number; to: number }
  currentCursor?: () => { from: number; to: number }
  canWrite: boolean
  usesPdfLatex: boolean
  /** the files of the document in their order, from the main file */
  readFiles: () => Promise<Map<string, string>>
  openFile: (path: string, line: number) => void
  currentText: () => string
  change: (
    changes: { from: number; to: number; insert: string }[],
    cursor?: number
  ) => void
  onClose: () => void
}

export default function MyDetailsModal({
  userId,
  accountName,
  fileName,
  text,
  cursor,
  currentCursor,
  canWrite,
  usesPdfLatex,
  readFiles,
  openFile,
  currentText,
  change,
  onClose,
}: MyDetailsModalProps) {
  const { t } = useTranslation()
  const id = useId()
  const [details, setDetails] = useState<Details>(
    () => loadDetails(userId) ?? { ...noDetails(), name: tidy(accountName) }
  )
  const [notSaved, setNotSaved] = useState(false)
  const [message, setMessage] = useState<Message | null>(null)
  // Only what was ticked or unticked by hand, by the id of the place
  const [choices, setChoices] = useState<ReadonlyMap<string, boolean>>(
    new Map()
  )
  const nameRef = useRef<HTMLInputElement>(null)

  const names: Record<Detail, string> = {
    name: t('my_details_name'),
    roll: t('my_details_roll'),
    programme: t('my_details_programme'),
    department: t('my_details_department'),
    supervisor: t('my_details_supervisor'),
    email: t('my_details_email'),
    course: t('my_details_course'),
  }
  const examples: Record<Detail, string> = {
    name: t('my_details_example_name'),
    roll: t('my_details_example_roll'),
    programme: t('my_details_example_programme'),
    department: t('my_details_example_department'),
    supervisor: t('my_details_example_supervisor'),
    email: t('my_details_example_email'),
    course: t('my_details_example_course'),
  }

  const update = (detail: Detail, value: string) => {
    const next = { ...details, [detail]: value }
    setDetails(next)
    setMessage(null)
    setNotSaved(!saveDetails(userId, next))
  }
  const clear = () => {
    clearDetails(userId)
    setDetails(noDetails())
    setChoices(new Map())
    setNotSaved(false)
    setMessage('cleared')
    nameRef.current?.focus()
  }

  const source = useMemo(() => text.toString(), [text])
  const { places, filled } = useMemo(
    () => findPlaces(source, details),
    [details, source]
  )
  const isTicked = (place: Place) =>
    place.insert !== null && (choices.get(place.id) ?? place.ticked)
  const chosen = places.filter(isTicked)
  const nothingToFill = places.every(
    place => place.state === 'other' || (place.after !== null && !place.ticked)
  )

  // Read again for each file that is opened, after changes to the one before
  const [files, setFiles] = useState<Map<string, string>>(new Map())
  const readRef = useRef(readFiles)
  readRef.current = readFiles
  useEffect(() => {
    let current = true
    readRef.current().then(
      result => {
        if (current) setFiles(result)
      },
      // Then only the open file is offered
      error => debugConsole.warn(error)
    )
    return () => {
      current = false
    }
  }, [fileName])
  const otherFiles = useMemo(
    () =>
      [...files].flatMap(([path, content]) => {
        if (path === fileName) return []
        const open = findPlaces(content, details).places.filter(
          place => place.state === 'placeholder'
        )
        return open.length
          ? [{ path, count: open.length, line: open[0].line }]
          : []
      }),
    [details, fileName, files]
  )

  const fill = () => {
    const changes = fillIn(currentText(), details, chosen, places)
    if (!changes || !canWrite) {
      setMessage('changed')
      return
    }
    setNotSaved(!saveDetails(userId, details))
    change(changes)
    setChoices(new Map())
    if (otherFiles.length) setMessage('filled')
    else onClose()
  }
  const insert = (detail: Detail) => {
    const latex = toLatex(details[detail])
    const at = currentCursor?.() ?? cursor
    change(
      [{ from: at.from, to: at.to, insert: latex }],
      at.from + latex.length
    )
    onClose()
  }
  const askFor = (detail: Detail) =>
    document.getElementById(`${id}-${detail}`)?.focus()

  const insertable = DETAILS.filter(detail => tidy(details[detail]))
  const otherLetters = (chosen.length ? chosen.map(p => p.detail) : []).some(
    detail => needsOtherFont(details[detail])
  )

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="my-details-modal"
      className="my-details"
      returnFocusOnDeactivate={false}
      initialFocus={() => nameRef.current ?? undefined}
    >
      <OLModalHeader>
        <OLModalTitle>{t('my_details_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody>
        <section className="my-details-form">
          <div className="my-details-top">
            <h3>{t('my_details_yours')}</h3>
            <OLButton
              variant="ghost"
              size="sm"
              disabled={isEmpty(details)}
              onClick={clear}
              leadingIcon={<Trash aria-hidden />}
            >
              {t('my_details_clear')}
            </OLButton>
          </div>
          {DETAILS.map(detail => (
            <OLFormGroup key={detail} controlId={`${id}-${detail}`}>
              <OLFormLabel>{names[detail]}</OLFormLabel>
              <OLFormControl
                ref={detail === 'name' ? nameRef : undefined}
                type="text"
                inputMode={detail === 'email' ? 'email' : undefined}
                autoComplete="off"
                spellCheck={false}
                maxLength={MAX_LENGTH}
                value={details[detail]}
                placeholder={examples[detail]}
                onChange={event => update(detail, event.target.value)}
              />
            </OLFormGroup>
          ))}
          <p className="my-details-hint">{t('my_details_private')}</p>
        </section>

        <section className="my-details-places">
          <div aria-live="polite">
            {message === 'cleared' && (
              <Notification type="info" content={t('my_details_cleared')} />
            )}
            {message === 'changed' && (
              <Notification type="warning" content={t('my_details_changed')} />
            )}
            {message === 'filled' && (
              <Notification
                type="success"
                content={t('my_details_filled', { file: fileName })}
              />
            )}
            {notSaved && (
              <Notification
                type="warning"
                content={t('my_details_not_saved')}
              />
            )}
            {!canWrite && (
              <Notification type="info" content={t('my_details_read_only')} />
            )}
          </div>

          {places.length > 0 && (
            <>
              <h3>{t('my_details_places', { file: fileName })}</h3>
              <p className="my-details-hint">{t('my_details_places_hint')}</p>
              <ul className="my-details-list">
                {places.map(place => (
                  <PlaceRow
                    key={place.id}
                    place={place}
                    name={names[place.detail]}
                    ticked={isTicked(place)}
                    onTick={ticked =>
                      setChoices(before =>
                        new Map(before).set(place.id, ticked)
                      )
                    }
                    askFor={() => askFor(place.detail)}
                  />
                ))}
              </ul>
            </>
          )}
          {otherLetters && (
            <p className="my-details-note">
              {usesPdfLatex
                ? t('my_details_letters_pdflatex')
                : t('my_details_letters_font')}
            </p>
          )}

          {nothingToFill && (
            <div className="my-details-nothing">
              <p>
                {filled > 0 ? (
                  <>
                    <CheckCircle weight="fill" aria-hidden />
                    {t('my_details_all_filled')}
                  </>
                ) : (
                  t('my_details_nothing')
                )}
              </p>
              {insertable.length > 0 && canWrite ? (
                <>
                  <p>{t('my_details_insert_hint')}</p>
                  <div className="my-details-insert">
                    {insertable.map(detail => (
                      <button
                        key={detail}
                        type="button"
                        onClick={() => insert(detail)}
                        aria-label={`${t('my_details_insert', {
                          detail: names[detail],
                        })}: ${tidy(details[detail])}`}
                      >
                        <span>{names[detail]}</span>
                        {tidy(details[detail])}
                      </button>
                    ))}
                  </div>
                </>
              ) : (
                insertable.length === 0 && <p>{t('my_details_type_first')}</p>
              )}
            </div>
          )}

          {otherFiles.length > 0 && (
            <div className="my-details-files">
              <h3>{t('my_details_files')}</h3>
              <ul>
                {otherFiles.map(({ path, count, line }) => (
                  <li key={path}>
                    <FileText aria-hidden />
                    <span>
                      {path}{' '}
                      <small>{t('my_details_file_count', { count })}</small>
                    </span>
                    <OLButton
                      variant="secondary"
                      size="sm"
                      aria-label={t('my_details_open_file', { file: path })}
                      onClick={() => {
                        setMessage(null)
                        openFile(path, line)
                      }}
                    >
                      {t('my_details_open')}
                    </OLButton>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onClose}>
          {t('close')}
        </OLButton>
        {places.length > 0 && (
          <OLButton
            variant="primary"
            disabled={!canWrite || chosen.length === 0}
            onClick={fill}
          >
            {chosen.length
              ? t('my_details_fill_in_count', { count: chosen.length })
              : t('my_details_fill_in')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

function PlaceRow({
  place,
  name,
  ticked,
  onTick,
  askFor,
}: {
  place: Place
  name: string
  ticked: boolean
  onTick: (ticked: boolean) => void
  askFor: () => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const hint =
    place.state === 'other'
      ? t('my_details_other')
      : place.after !== null && !place.ticked
        ? t('my_details_check')
        : null
  return (
    <li className={ticked ? 'is-ticked' : undefined}>
      <label htmlFor={id}>
        <input
          id={id}
          type="checkbox"
          checked={ticked}
          disabled={place.insert === null}
          aria-describedby={`${id}-change`}
          onChange={event => onTick(event.target.checked)}
        />
        <strong>{name}</strong>
        {place.command ? (
          <code>{place.command}</code>
        ) : (
          <span>{t('my_details_in_text')}</span>
        )}
        <span className="my-details-line">
          {t('my_details_line', { line: place.line })}
        </span>
      </label>
      <div id={`${id}-change`} className="my-details-change">
        <span className="my-details-before">
          <span className="visually-hidden">{t('my_details_now')} </span>
          {place.before || <em>{t('my_details_empty_now')}</em>}
        </span>
        <ArrowRight aria-hidden />
        {place.after === null ? (
          <button type="button" onClick={askFor}>
            {t('my_details_missing', { detail: name })}
          </button>
        ) : (
          <span className="my-details-after">
            <span className="visually-hidden">{t('my_details_new')} </span>
            {place.after}
          </span>
        )}
      </div>
      {hint && <p className="my-details-hint">{hint}</p>}
    </li>
  )
}
