import { useDeferredValue, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  CaretLeft,
  CaretRight,
  Certificate,
  EnvelopeSimple,
  FileText,
  IdentificationBadge,
  Medal,
} from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import Notification from '@/shared/components/notification'
import { useProjectContext } from '@/shared/context/project-context'
import { useFileTreeData } from '@/shared/context/file-tree-data-context'
import { useFileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { debugConsole } from '@/utils/debugging'
import { addFile, draftName, freeNameAt } from '../add-file'
import {
  Design,
  DESIGNS,
  FILE_NAMES,
  findProblem,
  mergeFile,
  peopleOf,
  Plan,
  TAGS_ON_A_PAGE,
  usedWords,
  Words,
} from '../designs'
import { MAX_OWN_FIELDS, ownFile, readOwn } from '../own-document'
import { guessColumn, guessName, listOf, MAX_ROWS, readRows } from '../rows'
import { missingLetters, needsUnicode } from '../tex-text'
import ListSection from './list-section'
import { NewFileButtons, NewFileMade } from './new-file'
import { Own, OwnPreview, OwnSection } from './own-section'
import PagePreview from './page-preview'
import WordsSection from './words-section'
import '../../stylesheets/mail-merge.scss'

const RANK = /rank|position|prize|place|award|स्थान|पुरस्कार/i
const BELOW = /dep|branch|college|school|institute|role|team|organi|विभाग/i

type Choice = Design | 'own'

const picturesIn = (paths: string[]) =>
  paths
    .filter(
      path => /\.(?:png|jpe?g|pdf)$/i.test(path) && !/[%#~\\{}^$&"]/.test(path)
    )
    .sort((a, b) => a.localeCompare(b))

export default function MailMergeModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation()
  const { projectSnapshot, project, projectId } = useProjectContext()
  const { fileTreeData } = useFileTreeData()
  const { pathInFolder, previewByPath } = useFileTreePathContext()
  const { currentDocument, currentDocumentId } = useEditorOpenDocContext()

  const [text, setText] = useState('')
  const [headsChoice, setHeadsChoice] = useState<boolean | null>(null)
  const [nameChoice, setNameChoice] = useState<number | null>(null)
  const [choice, setChoice] = useState<Choice>('certificate')
  const [look, setLook] = useState<
    Partial<Pick<Plan, 'rank' | 'below' | 'colour' | 'logo'>>
  >({})
  const [words, setWords] = useState<Words>(() => ({
    organiser: '',
    title: t('mail_merge_default_title'),
    lead: t('mail_merge_default_lead'),
    text: t('mail_merge_default_text'),
    date: '',
    signers: t('mail_merge_default_signers'),
    event: t('mail_merge_default_event'),
    from: t('mail_merge_default_from'),
    to: '',
    subject: t('mail_merge_default_subject'),
    letter: '',
    closing: t('mail_merge_default_closing'),
  }))
  // the certificate with a rank says something else, until one types
  const [rankWords, setRankWords] = useState<Partial<Words>>(() => ({
    title: t('mail_merge_default_rank_title'),
    text: t('mail_merge_default_rank_text'),
  }))
  const [letterWords, setLetterWords] = useState<Partial<Words>>({})
  const [person, setPerson] = useState(0)
  const [pictures, setPictures] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const [made, setMade] = useState<{ path: string; pages: number } | null>(null)

  const openPath = currentDocumentId ? pathInFolder(currentDocumentId) : null
  // the open document as it was when the window opened; read again at the end
  const readOpen = (): Own => {
    const source = currentDocument?.getSnapshot()
    return openPath &&
      /\.(?:tex|ltx)$/i.test(openPath) &&
      typeof source === 'string'
      ? { name: openPath, source }
      : null
  }
  const [own] = useState(readOpen)

  useEffect(() => {
    let current = true
    projectSnapshot.refresh().then(() => {
      if (!current) return
      setPictures(
        picturesIn(
          projectSnapshot.getBinaryFilePathsWithHash().map(({ path }) => path)
        )
      )
    }, debugConsole.error)
    return () => {
      current = false
    }
  }, [projectSnapshot])

  // a list of 500 is read while the next key may be pressed already
  const settled = useDeferredValue(text)
  const reading = useMemo(() => readRows(settled), [settled])
  const hasHeads = headsChoice ?? reading.hasHeads
  const list = useMemo(
    () =>
      listOf(reading, hasHeads, number =>
        number === 0
          ? t('mail_merge_column_name')
          : t('mail_merge_column', { number })
      ),
    [hasHeads, reading, t]
  )
  const name = Math.min(
    nameChoice ?? guessName(list),
    Math.max(0, list.heads.length - 1)
  )
  const nameHead = list.heads[name] ?? t('mail_merge_column_name')
  const design: Design = choice === 'own' ? 'certificate' : choice

  const plan = useMemo((): Plan => {
    const rank =
      look.rank === undefined ? guessColumn(list, RANK, [name]) : look.rank
    const second = guessColumn(list, BELOW, [name])
    const inList = (column: number) => column < list.heads.length
    return {
      design,
      list: { heads: list.heads, rows: list.rows.slice(0, MAX_ROWS) },
      name,
      rank: rank != null && inList(rank) ? rank : null,
      below: (look.below ?? (second == null ? [] : [second])).filter(inList),
      words: {
        ...words,
        ...(design === 'rank' ? rankWords : {}),
        ...(design === 'letter'
          ? {
              to: `{{${nameHead}}}`,
              letter: t('mail_merge_default_letter', {
                name: `{{${nameHead}}}`,
              }),
              ...letterWords,
            }
          : {}),
      },
      colour: look.colour ?? 'blue',
      logo: look.logo && pictures.includes(look.logo) ? look.logo : null,
      isLua: project?.compiler === 'lualatex',
    }
  }, [
    design,
    letterWords,
    list,
    look,
    name,
    nameHead,
    pictures,
    project?.compiler,
    rankWords,
    t,
    words,
  ])

  const onWords = (key: keyof Words, value: string) => {
    const update = { [key]: value }
    if (design === 'rank' && (key === 'title' || key === 'text')) {
      setRankWords({ ...rankWords, ...update })
    } else if (design === 'letter' && (key === 'to' || key === 'letter')) {
      setLetterWords({ ...letterWords, ...update })
    } else {
      setWords({ ...words, ...update })
    }
  }
  const onText = (value: string) => {
    setText(value)
    setHeadsChoice(null)
    setNameChoice(null)
    setLook(({ colour, logo }) => ({ colour, logo }))
    setPerson(0)
  }

  const ownRead = useMemo(
    () => (choice === 'own' && own ? readOwn(own.source, plan.list) : null),
    [choice, own, plan.list]
  )
  const people = useMemo(() => peopleOf(plan), [plan])
  const shown = Math.min(person, Math.max(0, people.length - 1))
  const pages =
    choice === 'tags'
      ? Math.ceil(people.length / TAGS_ON_A_PAGE)
      : people.length
  const firstOfPage =
    choice === 'tags' ? shown - (shown % TAGS_ON_A_PAGE) : shown
  const rowsOfPage = people.slice(
    firstOfPage,
    firstOfPage + (choice === 'tags' ? TAGS_ON_A_PAGE : 1)
  )

  const printed = useMemo(
    () =>
      [...(choice === 'own' ? [] : usedWords(plan)), ...people.flat()].join(
        '\n'
      ),
    [choice, people, plan]
  )
  const missing = useMemo(() => missingLetters(printed), [printed])
  const changesCompiler =
    needsUnicode(printed) && (project?.compiler ?? 'pdflatex') === 'pdflatex'

  const planProblem = findProblem(plan)
  const tooManyFields =
    choice === 'own'
      ? ownRead !== null &&
        'document' in ownRead &&
        ownRead.document.columns.length > MAX_OWN_FIELDS
      : planProblem?.kind === 'too-many-fields'
  const canMake =
    people.length > 0 &&
    !tooManyFields &&
    (choice !== 'own' || (ownRead !== null && 'document' in ownRead))

  const at = own ? own.name.lastIndexOf('/') + 1 : 0
  const folder = choice === 'own' && own ? own.name.slice(0, at) : ''
  const wanted =
    choice === 'own'
      ? own
        ? own.name.slice(at).replace(/(\.[a-z]+)$/i, '-for-each.tex')
        : 'for-each.tex'
      : FILE_NAMES[choice]
  const fileName = freeNameAt(fileTreeData, folder, wanted)
  // the same when the same file is sent again after a failure
  const draft = useRef({ wanted: '', name: '' })

  const make = async () => {
    if (!canMake || busy) return
    setProblem(null)
    let code: string | null
    if (choice === 'own') {
      const now = readOpen()
      code =
        now && now.name === own?.name
          ? ownFile(
              now.source,
              { heads: list.heads, rows: people },
              now.name.slice(at),
              plan.isLua
            )
          : null
      if (!code) {
        setProblem(t('mail_merge_own_changed'))
        return
      }
    } else {
      code = mergeFile(plan)
    }
    setBusy(true)
    if (draft.current.wanted !== wanted) {
      draft.current = { wanted, name: draftName(wanted) }
    }
    try {
      const made = await addFile({
        projectId,
        root: fileTreeData,
        path: folder,
        wanted,
        draft: draft.current.name,
        code,
      })
      setMade({ path: folder + made, pages: choice === 'own' ? 0 : pages })
    } catch (error) {
      debugConsole.error(error)
      setProblem(t('mail_merge_not_added'))
    } finally {
      setBusy(false)
    }
  }

  const choices: { value: Choice; label: string; Icon: typeof Certificate }[] =
    [
      {
        value: 'certificate',
        label: t('mail_merge_certificate'),
        Icon: Certificate,
      },
      { value: 'rank', label: t('mail_merge_rank'), Icon: Medal },
      { value: 'tags', label: t('mail_merge_tags'), Icon: IdentificationBadge },
      {
        value: 'letter',
        label: t('mail_merge_simple_letter'),
        Icon: EnvelopeSimple,
      },
      { value: 'own', label: t('mail_merge_own_document'), Icon: FileText },
    ]
  const preview = plan.logo ? previewByPath(plan.logo) : null
  const logoUrl =
    preview && /^(?:png|jpe?g)$/i.test(preview.extension) ? preview.url : null

  return (
    <OLModal
      show
      themed
      size="lg"
      onHide={onClose}
      id="mail-merge-modal"
      dialogClassName={made ? undefined : 'mail-merge-dialog'}
      fullscreen="md-down"
      scrollable
      backdrop={text && !made ? 'static' : true}
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('toolbox_mail_merge')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody className="mail-merge" tabIndex={-1}>
        {made ? (
          <NewFileMade
            path={made.path}
            title={t('mail_merge_ready', { name: made.path })}
          >
            <li>{t('mail_merge_ready_compile')}</li>
            {changesCompiler && <li>{t('mail_merge_ready_compiler')}</li>}
            <li>{t('mail_merge_ready_check')}</li>
            <li>{t('mail_merge_ready_list')}</li>
          </NewFileMade>
        ) : (
          <>
            <div className="mail-merge-form">
              {problem && <Notification type="error" content={problem} />}
              <ListSection
                text={text}
                hasHeads={hasHeads}
                list={list}
                nameColumn={name}
                leftOut={plan.list.rows.length - people.length}
                onText={onText}
                onHasHeads={setHeadsChoice}
                onNameColumn={setNameChoice}
                onExample={() => onText(t('mail_merge_example_list'))}
              />
              <fieldset className="mail-merge-section mail-merge-designs">
                <legend>{t('mail_merge_design')}</legend>
                {choices.map(({ value, label, Icon }) => (
                  <label key={value}>
                    <input
                      type="radio"
                      name="mail-merge-design"
                      checked={choice === value}
                      onChange={() => setChoice(value)}
                    />
                    <Icon size={28} aria-hidden />
                    <span>{label}</span>
                  </label>
                ))}
              </fieldset>
              {choice === 'own' ? (
                <OwnSection own={own} list={plan.list} />
              ) : (
                <WordsSection
                  plan={plan}
                  pictures={pictures}
                  onWords={onWords}
                  onPlan={change => setLook({ ...look, ...change })}
                />
              )}
            </div>
            <div className="mail-merge-view">
              {people.length > 1 && (
                <div className="mail-merge-people">
                  <OLButton
                    variant="ghost"
                    disabled={shown === 0}
                    aria-label={t('mail_merge_before')}
                    onClick={() => setPerson(shown - 1)}
                  >
                    <CaretLeft size={18} aria-hidden />
                  </OLButton>
                  <span role="status">
                    {t('mail_merge_person', {
                      name: people[shown][name],
                      number: shown + 1,
                      count: people.length,
                    })}
                  </span>
                  <OLButton
                    variant="ghost"
                    disabled={shown === people.length - 1}
                    aria-label={t('mail_merge_next')}
                    onClick={() => setPerson(shown + 1)}
                  >
                    <CaretRight size={18} aria-hidden />
                  </OLButton>
                </div>
              )}
              {choice === 'own' ? (
                <OwnPreview
                  own={own}
                  list={plan.list}
                  row={people[shown] ?? list.heads}
                />
              ) : (
                <PagePreview
                  plan={
                    people.length
                      ? plan
                      : { ...plan, name: 0, rank: null, below: [] }
                  }
                  rows={
                    people.length ? rowsOfPage : [[t('mail_merge_sample_name')]]
                  }
                  selected={shown - firstOfPage}
                  logoUrl={logoUrl}
                />
              )}
              <div className="mail-merge-notes" role="status">
                {changesCompiler && <p>{t('mail_merge_compiler')}</p>}
                {choice !== 'own' &&
                  usedWords(plan).some(text => /\[[^\]\n]+\]/.test(text)) && (
                    <p className="mail-merge-warning">
                      {t('mail_merge_to_fill')}
                    </p>
                  )}
                {missing.length > 0 && (
                  <p className="mail-merge-warning">
                    {t('mail_merge_missing_letters', {
                      letters: missing.slice(0, 12).join(' '),
                    })}
                  </p>
                )}
                {tooManyFields && (
                  <p className="mail-merge-warning">
                    {t('mail_merge_too_many_fields', { most: MAX_OWN_FIELDS })}
                  </p>
                )}
              </div>
            </div>
          </>
        )}
      </OLModalBody>
      <OLModalFooter>
        {made ? (
          <NewFileButtons
            path={made.path}
            closeLabel={t('mail_merge_look')}
            compileLabel={t('mail_merge_compile')}
            onClose={onClose}
          />
        ) : (
          <>
            <span className="mail-merge-count">
              {people.length === 0
                ? t('mail_merge_nobody')
                : t('mail_merge_people', { count: people.length })}
              {people.length > 0 && choice !== 'own' && (
                <>, {t('mail_merge_pages', { count: pages })}</>
              )}
            </span>
            <OLButton variant="secondary" onClick={onClose}>
              {t('cancel')}
            </OLButton>
            <OLButton
              variant="primary"
              onClick={make}
              disabled={!canMake}
              isLoading={busy}
              loadingLabel={t('mail_merge_making')}
            >
              {t('mail_merge_make', { name: fileName })}
            </OLButton>
          </>
        )}
      </OLModalFooter>
    </OLModal>
  )
}
