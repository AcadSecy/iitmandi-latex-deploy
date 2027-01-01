import { ChangeEvent, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { UploadSimple } from '@phosphor-icons/react'
import { useProjectContext } from '@/shared/context/project-context'
import { debugConsole } from '@/utils/debugging'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormSelect from '@/shared/components/ol/ol-form-select'
import { listDataFiles } from '../../../../insert-plot/frontend/js/project-data-files'
import { readDataFile } from '../../../../line-fit/frontend/js/project-file'
import { List, MAX_ROWS, repeatedNames } from '../rows'

const MAX_BYTES = 2 * 1024 * 1024

/** Where the list of people comes from, and what was read in it */
export default function ListSection({
  text,
  hasHeads,
  list,
  nameColumn,
  leftOut,
  onText,
  onHasHeads,
  onExample,
  onNameColumn,
}: {
  text: string
  hasHeads: boolean
  list: List
  nameColumn: number
  /** rows without a name */
  leftOut: number
  onText: (text: string) => void
  onHasHeads: (hasHeads: boolean) => void
  onExample: () => void
  onNameColumn: (column: number) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const { projectSnapshot } = useProjectContext()
  const [files, setFiles] = useState<string[]>([])
  const [failed, setFailed] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let current = true
    listDataFiles(projectSnapshot).then(
      files => current && setFiles(files),
      debugConsole.error
    )
    return () => {
      current = false
    }
  }, [projectSnapshot])

  const take = async (read: () => Promise<string>) => {
    setFailed(false)
    try {
      onText((await read()).replace(/^\ufeff/, ''))
    } catch (error) {
      debugConsole.error(error)
      setFailed(true)
    }
  }
  const openFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    take(async () => {
      if (file.size > MAX_BYTES) throw new Error('too large')
      const words = await file.text()
      // an Excel file is no text
      if (words.includes('\0') || words.startsWith('PK')) {
        throw new Error('not a text')
      }
      return words
    })
  }

  const repeated = list.rows.length ? repeatedNames(list, nameColumn) : []
  return (
    <section className="mail-merge-section">
      <h3>
        <label htmlFor={`${id}-list`}>{t('mail_merge_list')}</label>
      </h3>
      <p className="mail-merge-help">{t('mail_merge_list_help')}</p>
      <OLFormControl
        as="textarea"
        id={`${id}-list`}
        rows={5}
        value={text}
        spellCheck={false}
        placeholder={t('mail_merge_list_placeholder')}
        onChange={event => onText(event.target.value)}
      />
      <div className="mail-merge-row">
        {files.length > 0 && (
          <OLFormSelect
            aria-label={t('mail_merge_project_file')}
            value=""
            onChange={event => {
              const path = event.target.value
              if (path) take(() => readDataFile(projectSnapshot, path))
            }}
          >
            <option value="">{t('mail_merge_project_file')}</option>
            {files.map(path => (
              <option key={path}>{path}</option>
            ))}
          </OLFormSelect>
        )}
        <OLButton
          variant="secondary"
          size="sm"
          leadingIcon={<UploadSimple aria-hidden />}
          onClick={() => input.current?.click()}
        >
          {t('mail_merge_open_file')}
        </OLButton>
        <input
          ref={input}
          type="file"
          accept=".csv,.tsv,.txt,text/csv,text/plain"
          hidden
          onChange={openFile}
          data-testid="mail-merge-file"
        />
        {!text.trim() && (
          <OLButton variant="link" size="sm" onClick={onExample}>
            {t('mail_merge_example')}
          </OLButton>
        )}
      </div>
      {failed && (
        <p className="mail-merge-warning" role="alert">
          {t('mail_merge_file_failed')}
        </p>
      )}
      {text.trim() && (
        <>
          <div className="mail-merge-row">
            <label className="mail-merge-check">
              <input
                type="checkbox"
                checked={hasHeads}
                onChange={event => onHasHeads(event.target.checked)}
              />
              {t('mail_merge_has_heads')}
            </label>
            {list.heads.length > 1 && (
              <label className="mail-merge-column">
                {t('mail_merge_name_column')}
                <OLFormSelect
                  value={nameColumn}
                  onChange={event => onNameColumn(Number(event.target.value))}
                >
                  {list.heads.map((head, i) => (
                    <option key={i} value={i}>
                      {head}
                    </option>
                  ))}
                </OLFormSelect>
              </label>
            )}
          </div>
          <div role="status">
            {leftOut > 0 && (
              <p className="mail-merge-help">
                {t('mail_merge_no_name', { count: leftOut })}
              </p>
            )}
            {repeated.length > 0 && (
              <p className="mail-merge-warning">
                {t('mail_merge_repeated', {
                  names: repeated.slice(0, 3).join(', '),
                })}
              </p>
            )}
            {list.rows.length > MAX_ROWS && (
              <p className="mail-merge-warning">
                {t('mail_merge_too_many', {
                  rows: list.rows.length,
                  most: MAX_ROWS,
                })}
              </p>
            )}
          </div>
        </>
      )}
    </section>
  )
}
