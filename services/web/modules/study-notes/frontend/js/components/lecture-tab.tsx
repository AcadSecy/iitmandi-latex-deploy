import { useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FileText, TextIndent } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import OLFormControl from '@/shared/components/ol/ol-form-control'
import OLFormGroup from '@/shared/components/ol/ol-form-group'
import OLFormLabel from '@/shared/components/ol/ol-form-label'
import Notification from '@/shared/components/notification'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useProjectSettingsContext } from '@/features/ide-settings/context/project-settings-context'
import { debugConsole } from '@/utils/debugging'
import {
  addFile,
  draftName,
  freeNameAt,
} from '../../../../mail-merge/frontend/js/add-file'
import { useFileChange } from '../../../../reference-check/frontend/js/use-file-change'
import { folderOf } from '../../../../revision-cards/frontend/js/notes-reader'
import { documentEnd } from '../../../../iitmandi-logo/frontend/js/logo-insertion'
import { documentBodyStart } from '../../../../page-setup/frontend/js/preamble'
import {
  Course,
  courseFile,
  DEFAULT_NAMES,
  hasHindi,
  inputChange,
  inputCommand,
  lectureFile,
  lecturePath,
  longDate,
  readCourse,
  titleTex,
} from '../lecture'
import { folderFor } from '../new-files'
import type { TabProps } from '../tab-props'

const COURSE_NAME = 'course.tex'

/** Today where the student is, as a date field wants it */
function today() {
  const now = new Date()
  const two = (n: number) => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`
}

/** A new lecture for the course document, or the document with its first one */
export default function LectureTab({ files, main, actions, onMade }: TabProps) {
  const { t } = useTranslation()
  const { projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const changeFile = useFileChange()
  const course = useMemo(() => readCourse(files, main), [files, main])
  const [where, setWhere] = useState<'main' | 'course'>(
    course ? 'main' : 'course'
  )
  const isNew = !course || where === 'course'
  const courseName = freeNameAt(fileTreeData, '', COURSE_NAME)
  const [number, setNumber] = useState(String(course?.next ?? 1))
  const [date, setDate] = useState(today)
  const [title, setTitle] = useState('')
  const [withHeadings, setWithHeadings] = useState(false)
  const [details, setDetails] = useState({
    title: '',
    teacher: '',
    author: '',
  })
  const [makeMain, setMakeMain] = useState(true)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  // the same when the same file is sent again after a failure
  const drafts = useRef({
    lecture: draftName('lecture.tex'),
    course: draftName(COURSE_NAME),
  })

  const target: Pick<Course, 'names' | 'opening' | 'hindi'> & { main: string } =
    isNew
      ? {
          main: courseName,
          names: DEFAULT_NAMES,
          opening: { type: 'heading', command: 'section' },
          hindi: hasHindi(Object.values(details).join(' ') + title)
            ? { wrap: { open: '\\texthindi{', close: '}' } }
            : null,
        }
      : course
  const n = Number(number)
  const isNumber = /^\d{1,3}$/.test(number) && n > 0
  const path = folderOf(target.main) + lecturePath(target.names, n || 1)
  const isThere = isNumber && files.has(path)
  const tex = titleTex(title, target.hindi)
  const cannotPrint = hasHindi(title) && !target.hindi
  const hostText = course ? (files.get(course.host) ?? '') : ''
  // a document without an end gives no place for the line
  const bodyStart = documentBodyStart(hostText)
  const isBroken =
    !isNew && bodyStart !== -1 && documentEnd(hostText, bodyStart) === -1

  const code = lectureFile(target, n || 1, longDate(date), tex ?? '', {
    lecture: t('study_notes_lecture_word'),
    headings: withHeadings
      ? [
          t('study_notes_heading_short'),
          t('study_notes_heading_main'),
          t('study_notes_heading_questions'),
        ]
      : [],
  })
  const relative = lecturePath(target.names, n || 1)
  const courseCode = (lecture: string) =>
    courseFile(
      details,
      lecture,
      { by: teacher => t('study_notes_lectures_by', { teacher }) },
      title
    )
  const line = isNew
    ? courseCode(relative)
    : inputCommand(hostText, target.names, relative)

  const canMake =
    isNumber &&
    !isThere &&
    tex !== null &&
    !isBroken &&
    (!isNew || details.title.trim() !== '')

  const make = async () => {
    if (!canMake || busy) return
    setBusy(true)
    setFailed(false)
    try {
      const folder = await folderFor(
        projectId,
        fileTreeData,
        path.slice(0, path.lastIndexOf('/') + 1)
      )
      const name = await addFile({
        projectId,
        root: folder,
        path: '',
        wanted: path.slice(path.lastIndexOf('/') + 1),
        draft: drafts.current.lecture,
        code,
      })
      const made = path.slice(0, path.lastIndexOf('/') + 1) + name
      const inside = made.slice(folderOf(target.main).length)
      if (isNew) {
        const document = await addFile({
          projectId,
          root: fileTreeData,
          path: '',
          wanted: COURSE_NAME,
          draft: drafts.current.course,
          code: courseCode(inside),
        })
        onMade({
          path: document,
          title: t('study_notes_course_made', { name: document }),
          notes: (
            <>
              <li>{t('study_notes_course_made_lecture', { name: made })}</li>
              <li>{t('study_notes_course_made_next')}</li>
              {makeMain && <MakeMain path={document} />}
            </>
          ),
        })
        return
      }
      const result = await changeFile(course.host, text => {
        const change = inputChange(text, course.names, n, inside)
        return change && [change]
      }).catch(error => {
        debugConsole.error(error)
        return { status: 'failed' as const }
      })
      onMade({
        path: made,
        title: t('study_notes_lecture_made', { name: made }),
        notes: (
          <>
            {result.status === 'done' ? (
              <li>
                {t('study_notes_lecture_made_line', { name: course.host })}
              </li>
            ) : (
              <li>
                {t('study_notes_lecture_by_hand', { name: course.host })}{' '}
                <code>{inputCommand(hostText, course.names, inside)}</code>
              </li>
            )}
            <li>{t('study_notes_lecture_made_write')}</li>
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
    <div className="study-notes-lecture">
      <div className="study-notes-form">
        {course ? (
          course.lectures.length === 0 && (
            <fieldset className="study-notes-where">
              <legend>{t('study_notes_where')}</legend>
              {(['main', 'course'] as const).map(value => (
                <label key={value}>
                  <input
                    type="radio"
                    name="study-notes-where"
                    checked={where === value}
                    onChange={() => {
                      setWhere(value)
                      setNumber(String(value === 'main' ? course.next : 1))
                    }}
                  />
                  {value === 'main'
                    ? t('study_notes_where_main', { name: course.main })
                    : t('study_notes_where_course')}
                </label>
              ))}
            </fieldset>
          )
        ) : (
          <p>{t('study_notes_no_course')}</p>
        )}

        {isNew && (
          <>
            <OLFormGroup controlId="study-notes-course-title">
              <OLFormLabel>{t('study_notes_course_title')}</OLFormLabel>
              <OLFormControl
                value={details.title}
                maxLength={150}
                onChange={event =>
                  setDetails({ ...details, title: event.target.value })
                }
              />
            </OLFormGroup>
            <div className="study-notes-pair">
              <OLFormGroup controlId="study-notes-teacher">
                <OLFormLabel>{t('study_notes_teacher')}</OLFormLabel>
                <OLFormControl
                  value={details.teacher}
                  maxLength={100}
                  onChange={event =>
                    setDetails({ ...details, teacher: event.target.value })
                  }
                />
              </OLFormGroup>
              <OLFormGroup controlId="study-notes-author">
                <OLFormLabel>{t('study_notes_author')}</OLFormLabel>
                <OLFormControl
                  value={details.author}
                  maxLength={100}
                  onChange={event =>
                    setDetails({ ...details, author: event.target.value })
                  }
                />
              </OLFormGroup>
            </div>
            <h3>{t('study_notes_first_lecture')}</h3>
          </>
        )}

        <OLFormGroup controlId="study-notes-title">
          <OLFormLabel>{t('study_notes_title')}</OLFormLabel>
          <OLFormControl
            value={title}
            maxLength={200}
            placeholder={t('study_notes_title_example')}
            onChange={event => setTitle(event.target.value)}
            onKeyDown={event => event.key === 'Enter' && make()}
            aria-invalid={tex === null}
            aria-describedby="study-notes-title-note"
          />
          <p id="study-notes-title-note" role="status">
            {tex === null
              ? t('study_notes_title_open')
              : cannotPrint
                ? t('study_notes_title_hindi')
                : t('study_notes_title_help')}
          </p>
        </OLFormGroup>
        <div className="study-notes-pair">
          <OLFormGroup controlId="study-notes-number">
            <OLFormLabel>{t('study_notes_number')}</OLFormLabel>
            <OLFormControl
              type="number"
              min={1}
              max={999}
              value={number}
              onChange={event => setNumber(event.target.value)}
              aria-invalid={!isNumber || isThere}
            />
          </OLFormGroup>
          <OLFormGroup controlId="study-notes-date">
            <OLFormLabel>{t('study_notes_date')}</OLFormLabel>
            <OLFormControl
              type="date"
              value={date}
              onChange={event => setDate(event.target.value)}
            />
          </OLFormGroup>
        </div>
        {(isThere || !isNumber) && (
          <p className="study-notes-warning" role="alert">
            {isThere
              ? t('study_notes_number_taken', { name: path })
              : t('study_notes_number_wrong')}
          </p>
        )}
        <OLFormCheckbox
          id="study-notes-headings"
          checked={withHeadings}
          onChange={event => setWithHeadings(event.target.checked)}
          label={t('study_notes_with_headings')}
        />
        {isNew && (
          <OLFormCheckbox
            id="study-notes-make-main"
            checked={makeMain}
            onChange={event => setMakeMain(event.target.checked)}
            label={t('study_notes_make_main')}
          />
        )}
        {isBroken && (
          <Notification
            type="warning"
            content={t('study_notes_no_end', { name: course!.host })}
          />
        )}
        {!isNew && course.includeOnly && (
          <Notification type="info" content={t('study_notes_include_only')} />
        )}
        {failed && (
          <Notification type="error" content={t('study_notes_not_added')} />
        )}
      </div>

      <div className="study-notes-files" aria-label={t('study_notes_preview')}>
        <figure>
          <figcaption>
            <FileText size={18} aria-hidden />
            <span>{t('study_notes_new_file', { name: path })}</span>
          </figcaption>
          <pre>{code.trimEnd()}</pre>
        </figure>
        <figure>
          <figcaption>
            <TextIndent size={18} aria-hidden />
            <span>
              {isNew
                ? t('study_notes_new_file', { name: courseName })
                : t('study_notes_new_line', { name: course.host })}
            </span>
          </figcaption>
          <pre>{line.trimEnd()}</pre>
        </figure>
      </div>

      {actions(
        <OLButton
          variant="primary"
          disabled={!canMake}
          isLoading={busy}
          loadingLabel={t('study_notes_making')}
          onClick={make}
        >
          {isNew
            ? t('study_notes_make_course')
            : t('study_notes_make_lecture', { number: n || '' })}
        </OLButton>
      )}
    </div>
  )
}

/** Makes the new course the main file once the file tree has it */
function MakeMain({ path }: { path: string }) {
  const { t } = useTranslation()
  const { findEntityByPath } = useFileTreePathContext()
  const { setRootDocId } = useProjectSettingsContext()
  const found = findEntityByPath(path)
  const id = found?.type === 'doc' ? found.entity._id : null
  const done = useRef(false)
  useEffect(() => {
    if (!id || done.current) return
    done.current = true
    setRootDocId(id)
  }, [id, setRootDocId])
  return <li>{t('study_notes_course_made_main')}</li>
}
