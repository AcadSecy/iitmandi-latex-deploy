import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  CaretDown,
  CaretUp,
  CheckSquareOffset,
  ListChecks,
  Plus,
  Question as QuestionIcon,
  Shuffle,
  TextUnderline,
} from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLToggleButton from '@/shared/components/ol/ol-toggle-button'
import OLToggleButtonGroup from '@/shared/components/ol/ol-toggle-button-group'
import Notification from '@/shared/components/notification'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { debugConsole } from '@/utils/debugging'
import { namesIn } from '../../../../paste-image/frontend/js/utils/upload-pasted-image'
import { folderAt } from '../../../../slides-maker/frontend/js/add-slides'
import { addPaper, draftName, freeName } from '../add-paper'
import { dropDraft, keepDraft, markOf, readDraft } from '../draft'
import { isEmptyFile } from '../empty-file'
import {
  answerKey,
  Heading,
  isQuestion,
  isUntouched,
  Item,
  Kind,
  LETTERS,
  marksText,
  newPaper,
  newQuestion,
  newSection,
  Paper,
  questionsOf,
  shuffle,
  totalMarks,
} from '../paper'
import { readPaper } from '../read-paper'
import { writePaper } from '../write-paper'
import Field from './field'
import ItemList from './item-list'
import PaperPreview from './paper-preview'
import { ProblemOf } from './question-form'
import '../../stylesheets/question-paper.scss'

export type PaperEditor = {
  text: () => string
  replace: (before: string, after: string) => boolean
}

const HEADING = 'heading'
const VERSIONS = 'versions'

/** What the open file is, and the paper that the window starts with */
function startFrom(text: string, projectId: string) {
  const own = readPaper(text)
  const base = own ? markOf(text) : null
  const draft = readDraft(projectId, base)
  return {
    text,
    own,
    base,
    isEmpty: !own && isEmptyFile(text),
    paper: draft ?? own?.paper ?? newPaper(),
    hasDraft: draft !== null,
  }
}

export default function QuestionPaperModal({
  editor,
  canAddFile,
  onAdded,
  onClose,
}: {
  editor: PaperEditor
  canAddFile: boolean
  /** With the path of the new file */
  onAdded: (path: string) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { projectId, project } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const { pathInFolder } = useFileTreePathContext()
  const [start, setStart] = useState(() => startFrom(editor.text(), projectId))
  const [paper, setPaper] = useState<Paper>(start.paper)
  const [isFromDraft, setFromDraft] = useState(start.hasDraft)
  const [openId, setOpenId] = useState<string | null>(
    start.paper.items.length === 0 ? HEADING : null
  )
  const [removed, setRemoved] = useState<{ item: Item; index: number } | null>(
    null
  )
  const [isStrict, setStrict] = useState(false)
  const [isBusy, setBusy] = useState(false)
  const [failure, setFailure] = useState<'changed' | 'not-added' | null>(null)
  // on a phone, the questions or the sheet
  const [showsSheet, setShowsSheet] = useState(false)
  const draft = useRef(draftName())
  const isDone = useRef(false)
  const { heading, items, versions } = paper

  // the draft follows a moment after the typing, and when the window closes
  const latest = useRef(paper)
  latest.current = paper
  const keep = useCallback(() => {
    if (isDone.current) return
    if (latest.current === start.paper && !start.hasDraft) return
    if (isUntouched(latest.current)) dropDraft(projectId, start.base)
    else keepDraft(projectId, start.base, latest.current)
  }, [projectId, start])
  useEffect(() => {
    const timer = window.setTimeout(keep, 600)
    return () => window.clearTimeout(timer)
  }, [keep, paper])
  useEffect(() => {
    window.addEventListener('pagehide', keep)
    return () => {
      window.removeEventListener('pagehide', keep)
      keep()
    }
  }, [keep])

  const shown = useDeferredValue(paper)
  const problems = useMemo(() => writePaper(shown).problems, [shown])
  const problemOf: ProblemOf = (id, field) =>
    problems.find(problem => problem.id === id && problem.field === field)
      ?.problem

  const change = (part: Partial<Paper>) =>
    setPaper(paper => ({ ...paper, ...part }))
  const setHeading = (part: Partial<Heading>) =>
    setPaper(paper => ({ ...paper, heading: { ...paper.heading, ...part } }))
  const changeItems = (update: (items: Item[]) => Item[]) =>
    setPaper(paper => ({ ...paper, items: update(paper.items) }))

  const focusOn = (place: string) =>
    window.setTimeout(() => {
      const field = document.querySelector<HTMLElement>(
        `#question-paper-modal [data-place="${place}"]`
      )
      field?.focus()
      field?.scrollIntoView?.({ block: 'center' })
    }, 30)

  const add = (item: Item) => {
    setShowsSheet(false)
    changeItems(items => {
      // after the open one, or at the end
      const at = items.findIndex(({ id }) => id === openId)
      return at === -1
        ? [...items, item]
        : [...items.slice(0, at + 1), item, ...items.slice(at + 1)]
    })
    setOpenId(item.id)
    focusOn(`${item.id}/${item.type === 'section' ? 'title' : 'text'}`)
  }
  const addSection = () => {
    const count = items.filter(({ type }) => type === 'section').length
    add(newSection(`Section ${String.fromCharCode(65 + (count % 26))}`))
  }

  const remove = (index: number) => {
    setRemoved({ item: items[index], index })
    changeItems(items => items.filter((_, at) => at !== index))
    setOpenId(null)
  }
  const bringBack = () => {
    if (!removed) return
    const { item, index } = removed
    changeItems(items => [
      ...items.slice(0, index),
      item,
      ...items.slice(index),
    ])
    setOpenId(item.id)
    setRemoved(null)
  }

  const startAgain = () => {
    dropDraft(projectId, start.base)
    isDone.current = false
    const next = startFrom(editor.text(), projectId)
    setStart(next)
    setPaper(next.paper)
    setFromDraft(false)
    setFailure(null)
    setRemoved(null)
    setOpenId(next.paper.items.length === 0 ? HEADING : null)
  }

  const rootPath = project?.rootDocId ? pathInFolder(project.rootDocId) : null
  const folder = rootPath?.includes('/')
    ? rootPath.slice(0, rootPath.lastIndexOf('/') + 1)
    : ''
  const fileName = freeName(
    namesIn((fileTreeData && folderAt(fileTreeData, folder)) ?? undefined)
  )
  const writesHere = start.own !== null || start.isEmpty
  const count = questionsOf(paper).length
  const total = totalMarks(paper)

  const finished = () => {
    isDone.current = true
    dropDraft(projectId, start.base)
  }
  /** The LaTeX, or null after the person was led to what is wrong */
  const codeOf = () => {
    const { code, problems } = writePaper(paper)
    const [first] = problems
    if (!first) return code
    setStrict(true)
    setShowsSheet(false)
    const owner = items.find(
      item =>
        item.id === first.id ||
        (isQuestion(item) &&
          [...item.parts, ...item.options].some(({ id }) => id === first.id))
    )
    setOpenId(owner?.id ?? HEADING)
    focusOn(`${first.id}/${first.field}`)
    return null
  }
  const writeHere = () => {
    const code = codeOf()
    if (code === null) return
    if (!editor.replace(start.text, code)) {
      setFailure('changed')
      return
    }
    finished()
    onClose()
  }
  const addFile = async () => {
    const code = codeOf()
    if (code === null || isBusy) return
    setBusy(true)
    setFailure(null)
    try {
      const name = await addPaper(
        projectId,
        fileTreeData,
        folder,
        code,
        draft.current
      )
      finished()
      onAdded(folder + name)
    } catch (error) {
      debugConsole.error(error)
      setFailure('not-added')
      setBusy(false)
    }
  }

  const keyText = (version: number) =>
    answerKey(paper, version)
      .map(({ number, answer }) => `${number}. ${answer}`)
      .join('  ')
  const allKeys = LETTERS.slice(0, versions)
    .map((letter, version) => `Version ${letter}: ${keyText(version)}`)
    .join('\n')
  const hasKey = answerKey(paper, 0).length > 0

  const kinds: { kind: Kind; name: string; icon: JSX.Element }[] = [
    {
      kind: 'open',
      name: t('question_paper_kind_open'),
      icon: <QuestionIcon aria-hidden />,
    },
    {
      kind: 'choice',
      name: t('question_paper_kind_choice'),
      icon: <ListChecks aria-hidden />,
    },
    {
      kind: 'truefalse',
      name: t('question_paper_kind_truefalse'),
      icon: <CheckSquareOffset aria-hidden />,
    },
    {
      kind: 'blank',
      name: t('question_paper_kind_blank'),
      icon: <TextUnderline aria-hidden />,
    },
  ]

  const headingField = (
    field: 'course' | 'title' | 'date' | 'time' | 'marks',
    label: string,
    placeholder: string
  ) => (
    <Field
      label={label}
      value={heading[field]}
      placeholder={placeholder}
      problem={problemOf(HEADING, field)}
      isStrict={isStrict}
      place={`${HEADING}/${field}`}
      onChange={value => setHeading({ [field]: value })}
    />
  )
  const summary = [heading.course, heading.title, heading.date, heading.time]
    .map(text => text.trim())
    .filter(Boolean)
    .join(' · ')

  return (
    <OLModal
      show
      themed
      size="lg"
      scrollable
      onHide={onClose}
      id="question-paper-modal"
      dialogClassName="question-paper-dialog"
      fullscreen="md-down"
      backdrop="static"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#question-paper-modal [data-place="heading/course"]'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_question_paper')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody
        tabIndex={-1}
        className="question-paper"
        data-sheet={showsSheet || undefined}
      >
        <div className="question-paper-switch">
          <OLToggleButtonGroup
            type="radio"
            name="question-paper-view"
            value={showsSheet ? 'sheet' : 'write'}
            onChange={(value: string) => setShowsSheet(value === 'sheet')}
            aria-label={t('question_paper_view')}
          >
            <OLToggleButton
              variant="secondary"
              id="question-paper-view-write"
              value="write"
            >
              {t('question_paper_write')}
            </OLToggleButton>
            <OLToggleButton
              variant="secondary"
              id="question-paper-view-sheet"
              value="sheet"
            >
              {t('question_paper_preview')}
            </OLToggleButton>
          </OLToggleButtonGroup>
        </div>

        <div className="question-paper-write">
          {failure && (
            <Notification
              type="error"
              content={
                failure === 'changed'
                  ? t('question_paper_changed')
                  : t('question_paper_not_added')
              }
            />
          )}
          {isFromDraft && (
            <Notification
              type="info"
              content={t('question_paper_draft_back')}
              action={
                <OLButton variant="secondary" size="sm" onClick={startAgain}>
                  {t('question_paper_start_again')}
                </OLButton>
              }
            />
          )}
          {start.own && start.own.lost.length > 0 && (
            <Notification
              type="warning"
              content={
                <>
                  {t('question_paper_lost')}
                  <pre className="question-paper-lost">
                    {start.own.lost.slice(0, 6).join('\n')}
                    {start.own.lost.length > 6 && '\n…'}
                  </pre>
                </>
              }
            />
          )}

          <section
            className="question-paper-card"
            data-open={openId === HEADING || undefined}
          >
            <button
              type="button"
              className="question-paper-open"
              aria-expanded={openId === HEADING}
              onClick={() => setOpenId(openId === HEADING ? null : HEADING)}
            >
              <span className="question-paper-snippet">
                <strong>{t('question_paper_heading')}</strong>
                {openId !== HEADING && summary && <small>{summary}</small>}
              </span>
              {openId === HEADING ? (
                <CaretUp aria-hidden />
              ) : (
                <CaretDown aria-hidden />
              )}
            </button>
            {openId === HEADING && (
              <div className="question-paper-card-body question-paper-form-fields">
                <div className="question-paper-pair">
                  {headingField(
                    'course',
                    t('question_paper_course'),
                    t('question_paper_course_example')
                  )}
                  {headingField(
                    'title',
                    t('question_paper_title'),
                    t('question_paper_title_example')
                  )}
                </div>
                <div className="question-paper-three">
                  {headingField(
                    'date',
                    t('question_paper_date'),
                    t('question_paper_date_example')
                  )}
                  {headingField(
                    'time',
                    t('question_paper_time'),
                    t('question_paper_time_example')
                  )}
                  {headingField(
                    'marks',
                    t('question_paper_maximum'),
                    t('question_paper_maximum_sum', {
                      marks: marksText(total),
                    })
                  )}
                </div>
                <Field
                  label={t('question_paper_instructions')}
                  value={heading.instructions}
                  placeholder={t('question_paper_instructions_example')}
                  rows={2}
                  problem={problemOf(HEADING, 'instructions')}
                  isStrict={isStrict}
                  place={`${HEADING}/instructions`}
                  onChange={instructions => setHeading({ instructions })}
                />
                <label className="question-paper-check">
                  <input
                    type="checkbox"
                    checked={heading.hasNameLine}
                    onChange={event =>
                      setHeading({ hasNameLine: event.target.checked })
                    }
                  />
                  {t('question_paper_name_line')}
                </label>
              </div>
            )}
          </section>

          <ItemList
            items={items}
            openId={openId}
            problemOf={problemOf}
            isStrict={isStrict}
            onOpen={setOpenId}
            onChange={changeItems}
            onRemove={remove}
          />

          <div role="status">
            {removed && (
              <p className="question-paper-removed">
                {removed.item.type === 'section'
                  ? t('question_paper_section_removed')
                  : t('question_paper_removed')}
                <OLButton variant="ghost" size="sm" onClick={bringBack}>
                  {t('question_paper_bring_back')}
                </OLButton>
              </p>
            )}
          </div>

          <div
            className="question-paper-add"
            role="group"
            aria-label={t('question_paper_add')}
          >
            {kinds.map(({ kind, name, icon }) => (
              <button
                key={kind}
                type="button"
                onClick={() => add(newQuestion(kind))}
              >
                {icon}
                {name}
              </button>
            ))}
            <button type="button" onClick={addSection}>
              <Plus aria-hidden />
              {t('question_paper_section')}
            </button>
          </div>

          <section
            className="question-paper-card"
            data-open={openId === VERSIONS || undefined}
          >
            <button
              type="button"
              className="question-paper-open"
              aria-expanded={openId === VERSIONS}
              onClick={() => setOpenId(openId === VERSIONS ? null : VERSIONS)}
            >
              <span className="question-paper-snippet">
                <strong>{t('question_paper_versions')}</strong>
                {openId !== VERSIONS && (
                  <small>
                    {versions === 1
                      ? t('question_paper_versions_one')
                      : LETTERS.slice(0, versions).join(', ')}
                  </small>
                )}
              </span>
              {openId === VERSIONS ? (
                <CaretUp aria-hidden />
              ) : (
                <CaretDown aria-hidden />
              )}
            </button>
            {openId === VERSIONS && (
              <div className="question-paper-card-body question-paper-form-fields">
                <p className="question-paper-hint">
                  {t('question_paper_versions_help')}
                </p>
                <div className="question-paper-row">
                  <OLToggleButtonGroup
                    type="radio"
                    name="question-paper-versions"
                    value={versions}
                    onChange={(versions: number) =>
                      setPaper(paper => ({
                        ...(paper.versions === 1 ? shuffle(paper) : paper),
                        versions,
                        printed: Math.min(paper.printed, versions - 1),
                      }))
                    }
                    aria-label={t('question_paper_versions')}
                  >
                    {[1, 2, 3, 4].map(number => (
                      <OLToggleButton
                        key={number}
                        variant="secondary"
                        id={`question-paper-versions-${number}`}
                        value={number}
                      >
                        {number}
                      </OLToggleButton>
                    ))}
                  </OLToggleButtonGroup>
                  {versions > 1 && (
                    <OLButton
                      variant="secondary"
                      leadingIcon={<Shuffle aria-hidden />}
                      onClick={() => setPaper(paper => shuffle(paper))}
                    >
                      {t('question_paper_shuffle')}
                    </OLButton>
                  )}
                </div>
                {versions > 1 && (
                  <>
                    <label className="question-paper-check">
                      <input
                        type="checkbox"
                        checked={paper.mixQuestions}
                        onChange={event =>
                          change({ mixQuestions: event.target.checked })
                        }
                      />
                      {t('question_paper_mix_questions')}
                    </label>
                    <label className="question-paper-check">
                      <input
                        type="checkbox"
                        checked={paper.mixOptions}
                        onChange={event =>
                          change({ mixOptions: event.target.checked })
                        }
                      />
                      {t('question_paper_mix_options')}
                    </label>
                  </>
                )}
                {hasKey && (
                  <div className="question-paper-keys">
                    <div className="question-paper-label">
                      <strong>{t('question_paper_key')}</strong>
                      <CopyToClipboard
                        content={allKeys}
                        tooltipId="question-paper-copy-key"
                        kind="text"
                      />
                    </div>
                    <dl>
                      {LETTERS.slice(0, versions).map((letter, version) => (
                        <div key={letter}>
                          <dt>{letter}</dt>
                          <dd>
                            {answerKey(paper, version).map(
                              ({ number, answer }) => (
                                <span key={number}>
                                  {number}. <b>{answer || '?'}</b>
                                </span>
                              )
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        <div className="question-paper-side">
          <div className="question-paper-look">
            {versions > 1 && (
              <OLToggleButtonGroup
                type="radio"
                name="question-paper-printed"
                value={Math.min(paper.printed, versions - 1)}
                onChange={(printed: number) => change({ printed })}
                aria-label={t('question_paper_printed')}
              >
                {LETTERS.slice(0, versions).map((letter, version) => (
                  <OLToggleButton
                    key={letter}
                    variant="secondary"
                    size="sm"
                    id={`question-paper-printed-${letter}`}
                    value={version}
                  >
                    {letter}
                  </OLToggleButton>
                ))}
              </OLToggleButtonGroup>
            )}
            <label className="question-paper-check">
              <input
                type="checkbox"
                checked={paper.withSolutions}
                onChange={event =>
                  change({ withSolutions: event.target.checked })
                }
              />
              {t('question_paper_with_solutions')}
            </label>
          </div>
          {count === 0 && !summary ? (
            <div className="question-paper-sheet question-paper-empty">
              <p>{t('question_paper_empty')}</p>
            </div>
          ) : (
            <PaperPreview paper={shown} current={openId} onOpen={setOpenId} />
          )}
        </div>
      </OLModalBody>
      <OLModalFooter>
        <span className="question-paper-status" role="status">
          {t('question_paper_status', {
            count,
            marks: marksText(total),
          })}{' '}
          {t('question_paper_kept')}
        </span>
        <OLButton variant="secondary" onClick={onClose}>
          {t('close')}
        </OLButton>
        {writesHere && canAddFile && (
          <OLButton
            variant="secondary"
            disabled={count === 0 || isBusy}
            onClick={addFile}
          >
            {t('question_paper_new_instead')}
          </OLButton>
        )}
        {writesHere ? (
          <OLButton
            variant="primary"
            disabled={count === 0 || isBusy}
            onClick={writeHere}
          >
            {start.own
              ? t('question_paper_change')
              : t('question_paper_write_here')}
          </OLButton>
        ) : (
          <OLButton
            variant="primary"
            disabled={count === 0 || !canAddFile}
            isLoading={isBusy}
            loadingLabel={t('question_paper_making')}
            onClick={addFile}
          >
            {t('question_paper_make', { name: fileName })}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
