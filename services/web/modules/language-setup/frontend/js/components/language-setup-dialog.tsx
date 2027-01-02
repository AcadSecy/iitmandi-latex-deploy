import { ReactNode, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Text } from '@codemirror/state'
import { CheckCircle, Info, Warning } from '@phosphor-icons/react'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import Notification from '@/shared/components/notification'
import { CopyToClipboard } from '@/shared/components/copy-to-clipboard'
import usePersistedState from '@/shared/hooks/use-persisted-state'
import { debugConsole } from '@/utils/debugging'
import { hasPreamble } from '../../../../insert-plot/frontend/js/block-insertion'
import { wholePreamble } from '../../../../hindi-typing/frontend/js/hindi-setup'
import type { MainFile } from '../../../../hindi-typing/frontend/js/printing'
import type { TextChange } from '../../../../page-setup/frontend/js/preamble'
import {
  LANGUAGES,
  languageOf,
  type Language,
  type LanguageId,
} from '../languages'
import {
  languageChanges,
  planLanguage,
  sampleCode,
  type Plan,
} from '../plan-language'
import '../../stylesheets/language-setup.scss'

/** Null when the text is no longer what the window showed */
export type MakeChanges = (
  doc: string,
  cursor: number
) => { changes: TextChange[]; cursor: number | null } | null

const GROUPS: { kind: Language['kind']; label: string }[] = [
  { kind: 'indic', label: 'language_setup_india' },
  { kind: 'rtl', label: 'language_setup_right_to_left' },
  { kind: 'european', label: 'language_setup_europe' },
  { kind: 'cjk', label: 'language_setup_east_asia' },
]

const isKnown = (id: string) => LANGUAGES.some(language => language.id === id)

/** The name of a language in the language of the site */
function useNames() {
  const { i18n } = useTranslation()
  return useMemo(() => {
    let names: Intl.DisplayNames | null = null
    try {
      names = new Intl.DisplayNames([i18n.language || 'en', 'en'], {
        type: 'language',
      })
    } catch {
      // an old browser: the English name does
    }
    return (language: Language) =>
      names?.of(language.code.split('-')[0]) ??
      language.id[0].toUpperCase() + language.id.slice(1)
  }, [i18n.language])
}

export default function LanguageSetupDialog({
  text,
  compiler,
  readProject,
  openMain,
  onInsert,
  onCancel,
}: {
  text: Text
  compiler: string | undefined
  readProject: () => Promise<MainFile | null>
  openMain: (() => void) | null
  /** Says whether the changes were made */
  onInsert: (make: MakeChanges) => boolean
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const nameOf = useNames()
  const [kept, setKept] = usePersistedState<string>(
    'language-setup.language',
    'hindi'
  )
  const id = (isKnown(kept) ? kept : 'hindi') as LanguageId
  const language = languageOf(id)
  const name = nameOf(language)
  const [whole, setWhole] = useState(false)
  const [withSample, setWithSample] = useState(true)
  const [main, setMain] = useState<MainFile | null>(null)
  const [changed, setChanged] = useState(false)

  useEffect(() => {
    let isOpen = true
    readProject()
      .then(file => isOpen && setMain(file))
      // without it the open file alone decides
      .catch(debugConsole.error)
    return () => {
      isOpen = false
    }
  }, [readProject])

  const makePlan = useMemo(
    () => (doc: string, isHere: boolean) =>
      planLanguage(doc, id, {
        compiler,
        whole,
        preamble: main
          ? wholePreamble(main, main.path, isHere ? doc : main.text)
          : undefined,
      }),
    [compiler, id, main, whole]
  )
  const doc = useMemo(() => text.toString(), [text])
  const isHere = useMemo(() => hasPreamble(doc), [doc])
  const plan = useMemo(
    () => (isHere ? makePlan(doc, true) : main && makePlan(main.text, false)),
    [doc, isHere, main, makePlan]
  )

  // In a chapter the sample can be written once the main file is ready for it
  const canAdd = plan?.state === 'add' && isHere
  const canWrite = plan?.state === 'ready' && withSample
  const insert = () => {
    if (!plan) return
    const done = onInsert((now, cursor) => {
      if (!isHere) {
        return languageChanges(now, id, { text: now, wrap: plan.wrap }, cursor)
      }
      const fresh = makePlan(now, true)
      if (!fresh || fresh.lines.join('\n') !== plan.lines.join('\n')) {
        return null
      }
      return languageChanges(now, id, fresh, withSample ? cursor : null)
    })
    setChanged(!done)
  }

  return (
    <OLModal
      show
      themed
      scrollable
      onHide={onCancel}
      id="language-setup-modal"
      dialogClassName="language-setup-dialog"
      returnFocusOnDeactivate={false}
      initialFocus={() =>
        document.querySelector<HTMLElement>(
          '#language-setup-modal input[type=radio]:checked'
        ) ?? undefined
      }
    >
      <OLModalHeader>
        <OLModalTitle>{t('language_setup_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody tabIndex={-1}>
        <div className="language-setup">
          <div
            className="language-setup-list"
            role="radiogroup"
            aria-label={t('language_setup_choose')}
          >
            {GROUPS.map(({ kind, label }) => (
              <div key={kind} className="language-setup-group">
                <h3>{t(label)}</h3>
                <div className="language-setup-tiles">
                  {LANGUAGES.filter(item => item.kind === kind).map(item => (
                    <label key={item.id} className="language-setup-tile">
                      <input
                        type="radio"
                        name="language-setup-language"
                        value={item.id}
                        checked={item.id === id}
                        onChange={() => {
                          setKept(item.id)
                          setChanged(false)
                        }}
                      />
                      <span>
                        <bdi lang={item.code}>{item.own}</bdi>
                        {nameOf(item) !== item.own && (
                          <small>{nameOf(item)}</small>
                        )}
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div
            className="language-setup-details"
            role="region"
            aria-label={name}
          >
            <p
              className="language-setup-sample"
              lang={language.code}
              dir={language.kind === 'rtl' ? 'rtl' : 'ltr'}
            >
              {language.sample}
            </p>
            {plan?.canBeWhole && (
              <div
                className="language-setup-use"
                role="radiogroup"
                aria-label={t('language_setup_use')}
              >
                {[false, true].map(value => (
                  <label key={String(value)}>
                    <input
                      type="radio"
                      name="language-setup-use"
                      checked={plan.whole === value}
                      onChange={() => setWhole(value)}
                    />
                    <span>
                      {value
                        ? t('language_setup_whole', { language: name })
                        : t('language_setup_parts')}
                    </span>
                  </label>
                ))}
              </div>
            )}
            {changed && (
              <Notification
                type="warning"
                content={t('language_setup_changed')}
              />
            )}
            {plan ? (
              <PlanView
                id={id}
                name={name}
                plan={plan}
                isHere={isHere}
                mainPath={main?.path ?? null}
                openMain={openMain}
              />
            ) : (
              <Line kind="warning">{t('language_setup_no_main')}</Line>
            )}
            {id === 'hindi' && (
              <Line kind="note">{t('language_setup_hindi_tip')}</Line>
            )}
          </div>
        </div>
      </OLModalBody>
      <OLModalFooter className="language-setup-foot">
        {(canAdd || plan?.state === 'ready') && (
          <OLFormCheckbox
            id="language-setup-with-sample"
            label={t('language_setup_with_sample')}
            checked={withSample}
            onChange={event => setWithSample(event.target.checked)}
          />
        )}
        <OLButton variant="secondary" onClick={onCancel}>
          {t('cancel')}
        </OLButton>
        <OLButton
          variant="primary"
          disabled={!canAdd && !canWrite}
          onClick={insert}
        >
          {plan?.state === 'ready'
            ? t('language_setup_write_sample')
            : t('language_setup_add', { language: name })}
        </OLButton>
      </OLModalFooter>
    </OLModal>
  )
}

const ICONS = { good: CheckCircle, note: Info, warning: Warning }

function Line({
  kind,
  children,
}: {
  kind: keyof typeof ICONS
  children: ReactNode
}) {
  const Icon = ICONS[kind]
  return (
    <div className={`language-setup-line language-setup-${kind}`}>
      <Icon
        size={20}
        weight={kind === 'good' ? 'fill' : 'regular'}
        aria-hidden
      />
      <div>{children}</div>
    </div>
  )
}

function Code({ code, id }: { code: string; id: string }) {
  return (
    <div className="language-setup-code">
      <pre>
        <code>{code}</code>
      </pre>
      <CopyToClipboard content={code} tooltipId={id} kind="icon" />
    </div>
  )
}

function PlanView({
  id,
  name,
  plan,
  isHere,
  mainPath,
  openMain,
}: {
  id: LanguageId
  name: string
  plan: Plan
  isHere: boolean
  mainPath: string | null
  openMain: (() => void) | null
}) {
  const { t } = useTranslation()
  const { state, blocked, lines, wrap, whole } = plan
  if (state === 'blocked') {
    return (
      <Line kind="warning">
        {blocked === 'babel-elsewhere' && t('language_setup_babel_elsewhere')}
        {blocked === 'options-with-comments' &&
          t('language_setup_babel_comments')}
        {blocked === 'right-to-left' && t('language_setup_right_to_left_lua')}
      </Line>
    )
  }
  return (
    <>
      {state === 'ready' && (
        <Line kind="good">{t('language_setup_ready', { language: name })}</Line>
      )}
      {state === 'add' && (
        <section>
          <h3>
            {isHere
              ? t('language_setup_lines')
              : t('language_setup_lines_in_main', { file: mainPath })}
          </h3>
          <Code code={lines.join('\n')} id="language-setup-copy-lines" />
          {!isHere && openMain && (
            <OLButton variant="secondary" size="sm" onClick={openMain}>
              {t('language_setup_open_main')}
            </OLButton>
          )}
        </section>
      )}
      <section>
        <h3>{t('language_setup_write')}</h3>
        {wrap.open ? (
          <Code code={sampleCode(id, plan)} id="language-setup-copy-sample" />
        ) : (
          <p>
            {whole || state === 'ready'
              ? t('language_setup_write_plain')
              : t('language_setup_write_between')}
          </p>
        )}
      </section>
      {plan.compiler === 'switches' && (
        <Line kind="note">{t('language_setup_compiler_switches')}</Line>
      )}
      {plan.compiler === 'no' && (
        <Line kind="warning">{t('language_setup_compiler_change')}</Line>
      )}
      {plan.compiler === 'named' && (
        <Line kind="warning">{t('language_setup_compiler_named')}</Line>
      )}
    </>
  )
}
