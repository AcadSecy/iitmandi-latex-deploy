import {
  KeyboardEvent,
  ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowRight,
  BookOpenText,
  CaretDown,
  CaretUp,
  CheckCircle,
  DotsSixVertical,
  Files,
  Toolbox,
  X,
} from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import { isMac } from '@/shared/utils/os'
import { useCommandRegistry } from '@/features/ide-react/context/command-registry-context'
import { useEditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { useEditorOpenDocContext } from '@/features/ide-react/context/editor-open-doc-context'
import { useDetachCompileContext } from '@/shared/context/detach-compile-context'
import { useProjectContext } from '@/shared/context/project-context'
import { Progress, readProgress, saveProgress, START } from '../progress'
import { ExampleWords, Step, STEPS } from '../steps'
import { useCardPlace } from '../use-card-place'
import { useStepWatch } from '../use-step-watch'
import '../../stylesheets/first-steps.scss'

/** A file with more in it is somebody's work, not a place to try things */
const LONG_TEXT = 6000

const SAMPLES: Partial<Record<Step, string>> = {
  title: '\\title{My first document}',
  section: '\\section{My first section}',
  formula: '$E = mc^2$',
  list: '\\begin{itemize}\n  \\item The first point\n\\end{itemize}',
  reference: '\\label{eq:energy}\n\\ref{eq:energy}',
}

export default function FirstStepsCard({
  opened,
  onClose,
}: {
  /** Counts how often the tool was opened */
  opened: number
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [progress, setProgress] = useState(readProgress)
  const [small, setSmall] = useState(false)
  const [justDone, setJustDone] = useState<Step | null>(null)
  const card = useRef<HTMLElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const next = useRef<HTMLDivElement>(null)
  const step: Step | null = STEPS[progress.at] ?? null

  const change = useCallback((changes: Partial<Progress>) => {
    setProgress(progress => {
      const next = { ...progress, ...changes }
      saveProgress(next)
      return next
    })
  }, [])

  const { isPhone, isDocked, style, handle } = useCardPlace(
    card,
    progress.place,
    place => change({ place })
  )

  const finish = useCallback((step: Step) => {
    setJustDone(step)
    setProgress(progress => {
      if (progress.done.includes(step)) return progress
      const next = { ...progress, done: [...progress.done, step] }
      saveProgress(next)
      return next
    })
  }, [])

  const isDone = step !== null && justDone === step
  const { reading, length, putExample } = useStepWatch(
    isDone ? null : step,
    finish
  )
  const compile = useCompileWatch(step === 'compile' && !isDone, finish)

  const goTo = (at: number) => {
    setJustDone(null)
    change({ at })
    setSmall(false)
    // the button that was pressed goes away
    window.setTimeout(() => heading.current?.focus())
  }

  // To the card when it is opened, also when it was there already
  useEffect(() => {
    setSmall(false)
    window.setTimeout(() => heading.current?.focus())
  }, [opened])

  const words: ExampleWords = useMemo(
    () => ({
      title: t('first_steps_example_title'),
      section: t('first_steps_example_section'),
      sectionText: t('first_steps_example_section_text'),
      formula: t('first_steps_example_formula'),
      items: [t('first_steps_example_item'), t('first_steps_example_item_2')],
      equation: t('first_steps_example_equation'),
      sectionName: t('first_steps_example_section_name'),
      figure: t('first_steps_example_figure'),
      table: t('first_steps_example_table'),
      reference: t('first_steps_example_reference'),
      place: t('first_steps_example_place'),
    }),
    [t]
  )

  const names: Record<Step, string> = {
    title: t('first_steps_title'),
    compile: t('first_steps_compile'),
    section: t('first_steps_section'),
    formula: t('first_steps_formula'),
    list: t('first_steps_list'),
    reference: t('first_steps_reference'),
  }
  const helps: Record<Step, string> = {
    title: t('first_steps_title_help'),
    compile: t('first_steps_compile_help', {
      keys: isMac ? '⌘ Enter' : 'Ctrl Enter',
    }),
    section: t('first_steps_section_help'),
    formula: t('first_steps_formula_help'),
    list: t('first_steps_list_help'),
    reference: t('first_steps_reference_help'),
  }
  const praises: Record<Step, string> = {
    title: t('first_steps_title_done'),
    compile: t('first_steps_compile_done'),
    section: t('first_steps_section_done'),
    formula: t('first_steps_formula_done'),
    list: t('first_steps_list_done'),
    reference: t('first_steps_reference_done'),
  }

  const canWriteHere =
    reading !== null &&
    (reading.isMain || (reading.isEmpty && step === 'title'))

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return
    event.stopPropagation()
    onClose()
  }

  return (
    // eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      ref={card}
      className="first-steps"
      aria-label={t('toolbox_first_steps')}
      data-docked={isDocked || undefined}
      data-small={small || undefined}
      style={style}
      onKeyDown={onKeyDown}
    >
      <header className="first-steps-head">
        {!isPhone && (
          <button
            type="button"
            className="first-steps-tool first-steps-handle"
            aria-label={t('first_steps_move')}
            title={t('first_steps_move')}
            {...handle}
          >
            <DotsSixVertical size={20} weight="bold" aria-hidden />
          </button>
        )}
        <strong>{t('toolbox_first_steps')}</strong>
        <span className="first-steps-count">
          {step &&
            t('first_steps_count', { at: progress.at + 1, of: STEPS.length })}
        </span>
        <button
          type="button"
          className="first-steps-tool"
          aria-expanded={!small}
          aria-label={
            small ? t('first_steps_larger') : t('first_steps_smaller')
          }
          title={small ? t('first_steps_larger') : t('first_steps_smaller')}
          onClick={() => setSmall(!small)}
        >
          {small ? (
            <CaretUp size={18} aria-hidden />
          ) : (
            <CaretDown size={18} aria-hidden />
          )}
        </button>
        <button
          type="button"
          className="first-steps-tool"
          aria-label={t('first_steps_close')}
          title={t('first_steps_close')}
          onClick={onClose}
        >
          <X size={18} aria-hidden />
        </button>
      </header>

      <nav className="first-steps-bar" aria-label={t('first_steps_all')}>
        {STEPS.map((name, index) => {
          const done = progress.done.includes(name)
          const label = t(done ? 'first_steps_step_done' : 'first_steps_step', {
            number: index + 1,
            name: names[name],
          })
          return (
            <button
              key={name}
              type="button"
              aria-label={label}
              title={label}
              aria-current={name === step ? 'step' : undefined}
              data-done={done || undefined}
              onClick={() => goTo(index)}
            >
              <span />
            </button>
          )
        })}
      </nav>

      {!small && (
        <div className="first-steps-body">
          {step === null ? (
            <LastCard
              heading={heading}
              all={progress.done.length === STEPS.length}
              onAgain={() => {
                change({ ...START, place: progress.place })
                setJustDone(null)
                window.setTimeout(() => heading.current?.focus())
              }}
            />
          ) : (
            <>
              <div className="first-steps-words">
                <h3 ref={heading} tabIndex={-1}>
                  {names[step]}
                </h3>
                {!isDone && <p>{helps[step]}</p>}
                {!isDone && SAMPLES[step] && <pre>{SAMPLES[step]}</pre>}
                <div role="status">
                  {isDone && (
                    <p className="first-steps-praise">
                      <CheckCircle size={26} weight="fill" aria-hidden />
                      <span>{praises[step]}</span>
                    </p>
                  )}
                  {step === 'compile' && !isDone && compile.failed && (
                    <p className="first-steps-note">
                      {t('first_steps_compile_failed')}
                    </p>
                  )}
                </div>
                {!isDone && step !== 'compile' && !canWriteHere && (
                  <OpenMainFile isOther={reading !== null} />
                )}
                {!isDone &&
                  step === 'title' &&
                  canWriteHere &&
                  length > LONG_TEXT && (
                    <p className="first-steps-note">
                      {t('first_steps_long_text')}
                    </p>
                  )}
              </div>
              <div className="first-steps-actions" ref={next}>
                {isDone ? (
                  <OLButton
                    variant="primary"
                    trailingIcon={<ArrowRight size={18} aria-hidden />}
                    onClick={() => goTo(progress.at + 1)}
                  >
                    {progress.at + 1 < STEPS.length
                      ? t('first_steps_next')
                      : t('first_steps_finish')}
                  </OLButton>
                ) : (
                  <>
                    {step === 'compile' ? (
                      <OLButton
                        variant="secondary"
                        disabled={compile.compiling}
                        onClick={compile.start}
                      >
                        {t('first_steps_compile_now')}
                      </OLButton>
                    ) : (
                      <OLButton
                        variant="secondary"
                        disabled={!canWriteHere}
                        onClick={() => {
                          if (!putExample(words)) return
                          window.setTimeout(() =>
                            next.current?.querySelector('button')?.focus()
                          )
                        }}
                      >
                        {t('first_steps_example')}
                      </OLButton>
                    )}
                    <OLButton
                      variant="ghost"
                      onClick={() => goTo(progress.at + 1)}
                    >
                      {progress.done.includes(step)
                        ? t('first_steps_next')
                        : t('first_steps_skip')}
                    </OLButton>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}

/** Sees a compile that ends while its step is on show */
function useCompileWatch(isOn: boolean, onDone: (step: Step) => void) {
  const { compiling, error, pdfFile, startCompile } = useDetachCompileContext()
  const [failed, setFailed] = useState(false)
  const was = useRef(false)
  useEffect(() => {
    const ended = was.current && !compiling
    was.current = Boolean(compiling) && isOn
    if (!isOn || !ended) return
    const made = !error && Boolean(pdfFile)
    setFailed(!made)
    if (made) onDone('compile')
  }, [compiling, error, isOn, onDone, pdfFile])
  return {
    compiling: Boolean(compiling),
    failed: failed && !compiling,
    start: () => startCompile(),
  }
}

function OpenMainFile({ isOther }: { isOther: boolean }) {
  const { t } = useTranslation()
  const { project } = useProjectContext()
  const { currentDocumentId } = useEditorOpenDocContext()
  const { openDocWithId } = useEditorManagerContext()
  const rootDocId = project?.rootDocId
  const canOpen = rootDocId && !(isOther && rootDocId === currentDocumentId)
  return (
    <p className="first-steps-note">
      {t('first_steps_other_file')}{' '}
      {canOpen && (
        <button
          type="button"
          className="first-steps-link"
          onClick={() => openDocWithId(rootDocId)}
        >
          {t('first_steps_open_main')}
        </button>
      )}
    </p>
  )
}

function LastCard({
  heading,
  all,
  onAgain,
}: {
  heading: React.RefObject<HTMLHeadingElement>
  all: boolean
  onAgain: () => void
}) {
  const { t } = useTranslation()
  const { registry } = useCommandRegistry()
  const toolbox = registry.get('open-toolbox')
  return (
    <>
      <div className="first-steps-words">
        <h3 ref={heading} tabIndex={-1}>
          {all ? t('first_steps_end') : t('first_steps_end_skipped')}
        </h3>
        <p>{t('first_steps_end_help')}</p>
      </div>
      <ul className="first-steps-places">
        <li>
          <a href="/templates" target="_blank" rel="noopener noreferrer">
            <PlaceWords
              icon={<Files size={24} weight="duotone" aria-hidden />}
              name={t('first_steps_templates')}
              text={t('first_steps_templates_help')}
            />
          </a>
        </li>
        {toolbox?.handler && (
          <li>
            <button type="button" onClick={() => toolbox.handler?.({})}>
              <PlaceWords
                icon={<Toolbox size={24} weight="duotone" aria-hidden />}
                name={t('toolbox')}
                text={t('first_steps_toolbox_help')}
              />
            </button>
          </li>
        )}
        <li>
          <a href="/learn" target="_blank" rel="noopener noreferrer">
            <PlaceWords
              icon={<BookOpenText size={24} weight="duotone" aria-hidden />}
              name={t('first_steps_guide')}
              text={t('first_steps_guide_help')}
            />
          </a>
        </li>
      </ul>
      <div className="first-steps-actions">
        <OLButton variant="ghost" onClick={onAgain}>
          {t('first_steps_again')}
        </OLButton>
      </div>
    </>
  )
}

function PlaceWords({
  icon,
  name,
  text,
}: {
  icon: ReactNode
  name: string
  text: string
}) {
  return (
    <>
      {icon}
      <span>
        <strong>{name}</strong>
        <small>{text}</small>
      </span>
    </>
  )
}
