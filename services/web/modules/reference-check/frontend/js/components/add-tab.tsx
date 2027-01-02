import { ChangeEvent, DragEvent, useId, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { UploadSimple } from '@phosphor-icons/react'
import { debugConsole } from '@/utils/debugging'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import type { BibFile } from '../checks'
import {
  entryText,
  isGoodKey,
  MAX_TEXT,
  NewEntry,
  prepare,
  readImport,
} from '../import-refs'

export type Chosen = { entry: NewEntry; key: string }

const MAX_ENTRIES = 300

/** Sources from a file of another program, or pasted, for a .bib file */
export default function AddTab({
  files,
  targets,
  busy,
  onAdd,
}: {
  files: BibFile[]
  /** the .bib files that can be changed */
  targets: string[]
  busy: boolean
  /** `target` is null for a new file; true when they were added */
  onAdd: (
    chosen: Chosen[],
    strings: string[],
    target: string | null
  ) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState('')
  const [failed, setFailed] = useState(false)
  const [off, setOff] = useState<ReadonlyMap<number, boolean>>(new Map())
  const [keys, setKeys] = useState<ReadonlyMap<number, string>>(new Map())
  const [wanted, setWanted] = useState<string | null>(null)
  const [isOver, setIsOver] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  const result = useMemo(() => (text.trim() ? readImport(text) : null), [text])
  const candidates = useMemo(
    () =>
      result && 'entries' in result
        ? prepare(result.entries.slice(0, MAX_ENTRIES), files)
        : [],
    [files, result]
  )
  const target =
    (wanted && targets.includes(wanted) ? wanted : null) ??
    targets.find(path =>
      files.some(file => file.path === path && file.isLoaded)
    ) ??
    targets[0] ??
    null

  const isOn = (i: number) => off.get(i) ?? candidates[i].already === null
  const keyOf = (i: number) => keys.get(i) ?? candidates[i].key
  const chosen = candidates.flatMap(({ entry }, i) =>
    isOn(i) ? [{ entry, key: keyOf(i) }] : []
  )
  const takenKeys = new Set(
    files.flatMap(({ entries }) => entries.map(({ key }) => key.toLowerCase()))
  )
  const keyProblem = (i: number) => {
    const key = keyOf(i)
    if (!isGoodKey(key)) return t('reference_check_key_bad')
    const same = candidates.some(
      (_, other) =>
        other !== i &&
        isOn(other) &&
        keyOf(other).toLowerCase() === key.toLowerCase()
    )
    return same || takenKeys.has(key.toLowerCase())
      ? t('reference_check_key_taken')
      : null
  }
  const hasProblem = candidates.some((_, i) => isOn(i) && keyProblem(i))

  const take = (text: string) => {
    setText(text)
    setFailed(false)
    setOff(new Map())
    setKeys(new Map())
  }
  const open = async (list: FileList | null) => {
    const texts: string[] = []
    try {
      for (const file of [...(list ?? [])]) {
        if (file.size > MAX_TEXT) throw new Error('too large')
        const words = await file.text()
        if (words.includes('\0')) throw new Error('no text')
        texts.push(words)
      }
      if (texts.length) take(texts.join('\n'))
    } catch (error) {
      debugConsole.error(error)
      setFailed(true)
    }
  }
  const add = async () => {
    const strings = result && 'strings' in result ? result.strings : []
    if (await onAdd(chosen, strings, target)) take('')
  }

  const problem =
    result && 'problem' in result
      ? {
          unknown: t('reference_check_import_unknown'),
          empty: t('reference_check_import_empty'),
          broken: t('reference_check_import_broken', {
            line: 'line' in result ? result.line : 1,
          }),
        }[result.problem]
      : null

  return (
    <>
      <p>{t('reference_check_add_help')}</p>
      <div
        className="reference-check-drop"
        data-over={isOver || undefined}
        onDragOver={event => {
          event.preventDefault()
          setIsOver(true)
        }}
        onDragLeave={() => setIsOver(false)}
        onDrop={(event: DragEvent) => {
          event.preventDefault()
          event.stopPropagation()
          setIsOver(false)
          open(event.dataTransfer.files)
        }}
      >
        <label htmlFor={`${id}-text`}>{t('reference_check_paste')}</label>
        <OLFormControl
          as="textarea"
          id={`${id}-text`}
          rows={candidates.length > 0 ? 3 : 7}
          value={text}
          spellCheck={false}
          onChange={event => take(event.target.value.slice(0, MAX_TEXT))}
        />
        <OLButton
          variant="secondary"
          size="sm"
          leadingIcon={<UploadSimple aria-hidden />}
          onClick={() => input.current?.click()}
        >
          {t('reference_check_open_file')}
        </OLButton>
        <input
          ref={input}
          type="file"
          accept=".ris,.nbib,.enw,.bib,.txt,.ciw"
          multiple
          hidden
          data-testid="reference-check-file"
          onChange={(event: ChangeEvent<HTMLInputElement>) => {
            open(event.target.files).then(() => {
              if (input.current) input.current.value = ''
            })
          }}
        />
      </div>
      <div role="status">
        {failed && (
          <p className="reference-check-warning">
            {t('reference_check_file_failed')}
          </p>
        )}
        {problem && <p className="reference-check-warning">{problem}</p>}
      </div>
      {candidates.length > 0 && (
        <>
          <ul className="reference-check-candidates">
            {candidates.map(({ entry, title, about, already }, i) => {
              const isChosen = isOn(i)
              const wrong = isChosen ? keyProblem(i) : null
              return (
                <li key={i} data-off={!isChosen || undefined}>
                  <label className="reference-check-tick">
                    <input
                      type="checkbox"
                      checked={isChosen}
                      onChange={event =>
                        setOff(new Map(off).set(i, event.target.checked))
                      }
                    />
                    <span>
                      <span className="title">
                        {title || t('reference_check_no_title')}
                      </span>
                      {about && <span className="about">{about}</span>}
                    </span>
                  </label>
                  {already && (
                    <p className="reference-check-warning">
                      {t('reference_check_already', { key: already })}
                    </p>
                  )}
                  <div className="reference-check-key">
                    <label htmlFor={`${id}-key-${i}`}>
                      {t('reference_check_key')}
                    </label>
                    <OLFormControl
                      id={`${id}-key-${i}`}
                      size="sm"
                      value={keyOf(i)}
                      spellCheck={false}
                      autoComplete="off"
                      aria-invalid={wrong ? true : undefined}
                      onChange={event =>
                        setKeys(new Map(keys).set(i, event.target.value.trim()))
                      }
                    />
                    {wrong && (
                      <span className="reference-check-warning">{wrong}</span>
                    )}
                  </div>
                  <details>
                    <summary>{t('reference_check_code')}</summary>
                    <pre>{entryText(entry, keyOf(i))}</pre>
                  </details>
                </li>
              )
            })}
          </ul>
          {result &&
            'entries' in result &&
            result.entries.length > MAX_ENTRIES && (
              <p className="reference-check-warning">
                {t('reference_check_too_many', { most: MAX_ENTRIES })}
              </p>
            )}
          <div className="reference-check-target">
            {targets.length > 1 && (
              <label>
                {t('reference_check_into')}
                <OLFormSelect
                  value={target ?? ''}
                  onChange={event => setWanted(event.target.value)}
                >
                  {targets.map(path => (
                    <option key={path}>{path}</option>
                  ))}
                </OLFormSelect>
              </label>
            )}
            <OLButton
              variant="primary"
              disabled={chosen.length === 0 || hasProblem}
              isLoading={busy}
              loadingLabel={t('reference_check_adding')}
              onClick={add}
            >
              {t('reference_check_add', {
                count: chosen.length,
                file: target ?? 'references.bib',
              })}
            </OLButton>
          </div>
          <p className="reference-check-quiet">
            {target
              ? t('reference_check_add_end', { file: target })
              : t('reference_check_add_new')}
          </p>
        </>
      )}
    </>
  )
}
