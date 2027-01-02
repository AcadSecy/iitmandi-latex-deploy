import { ReactNode, useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Text } from '@codemirror/state'
import classNames from 'classnames'
import {
  OLModal,
  OLModalBody,
  OLModalFooter,
  OLModalHeader,
  OLModalTitle,
} from '@/shared/components/ol/ol-modal'
import OLButton from '@/shared/components/ol/ol-button'
import OLFormCheckbox from '@/shared/components/ol/ol-form-checkbox'
import { debugConsole } from '@/utils/debugging'
import { wholePreamble } from '../../../../hindi-typing/frontend/js/hindi-setup'
import {
  applyPrintSetup,
  DEFAULT_PROOF,
  MAX_BINDING,
  readPrintSetup,
  type PrintSetup,
  type Proof,
} from '../print-setup'
import { changedLines } from '../changed-lines'
import OpenPages from './open-pages'
import '../../stylesheets/print-setup.scss'

type Files = { path: string; read: (path: string) => string | null }

const PRESETS: {
  id: 'screen' | 'staples' | 'spiral' | 'book'
  setup: Omit<PrintSetup, 'proof'>
}[] = [
  {
    id: 'screen',
    setup: { twoSides: false, binding: 0, chaptersRight: false },
  },
  {
    id: 'staples',
    setup: { twoSides: false, binding: 5, chaptersRight: false },
  },
  {
    id: 'spiral',
    setup: { twoSides: true, binding: 10, chaptersRight: false },
  },
  { id: 'book', setup: { twoSides: true, binding: 12, chaptersRight: true } },
]

export default function PrintSetupDialog({
  text,
  readFiles,
  openMain,
  onApply,
  onCancel,
}: {
  text: Text
  readFiles: () => Promise<Files>
  openMain: (() => void) | null
  onApply: (change: (text: string) => string) => void
  onCancel: () => void
}) {
  const { t } = useTranslation()
  const doc = useMemo(() => text.toString(), [text])
  const [files, setFiles] = useState<Files | null>(null)
  const [changes, setChanges] = useState<Partial<PrintSetup>>({})

  useEffect(() => {
    let isOpen = true
    readFiles()
      .then(found => isOpen && setFiles(found))
      // without them the open file alone decides
      .catch(debugConsole.error)
    return () => {
      isOpen = false
    }
  }, [readFiles])

  // the class and packages that are files of the project
  const more = useMemo(
    () => (files ? wholePreamble(files, files.path, doc) : ''),
    [doc, files]
  )
  const info = useMemo(() => readPrintSetup(doc, more), [doc, more])
  const isReadable = typeof info !== 'string'
  const wanted = useMemo<PrintSetup | null>(
    () => (isReadable ? { ...info.setup, ...changes } : null),
    [changes, info, isReadable]
  )
  const next = useMemo(
    () => (wanted ? applyPrintSetup(doc, wanted, more) : doc),
    [doc, more, wanted]
  )
  const shown = useMemo(() => changedLines(doc, next), [doc, next])

  const change = (part: Partial<PrintSetup>) =>
    setChanges(now => ({ ...now, ...part }))

  return (
    <OLModal
      show
      themed
      scrollable
      onHide={onCancel}
      id="print-setup-modal"
      dialogClassName="print-setup-dialog"
      returnFocusOnDeactivate={false}
    >
      <OLModalHeader>
        <OLModalTitle>{t('print_setup_title')}</OLModalTitle>
      </OLModalHeader>
      <OLModalBody tabIndex={-1}>
        {!isReadable && (
          <div className="print-setup-message">
            <p>
              {info === 'no-preamble' && t('print_setup_not_main_file')}
              {info === 'own-pages' && t('print_setup_own_pages')}
              {info === 'broken-proof' && t('print_setup_broken_proof')}
            </p>
            {info === 'no-preamble' && openMain && (
              <OLButton variant="secondary" onClick={openMain}>
                {t('print_setup_open_main')}
              </OLButton>
            )}
          </div>
        )}
        {isReadable && wanted && (
          <div className="print-setup">
            <div className="print-setup-choices">
              <Presets
                wanted={wanted}
                hasChapters={info.hasChapters}
                onPick={change}
              />
              <Sides
                twoSides={wanted.twoSides}
                onChange={twoSides => change({ twoSides })}
              />
              <Binding
                binding={wanted.binding}
                onChange={binding => change({ binding })}
              />
              {info.losesMargins &&
                Boolean(wanted.binding) &&
                wanted.binding !== info.setup.binding && (
                  <p className="print-setup-quiet">
                    {t('print_setup_new_margins')}
                  </p>
                )}
              {info.hasChapters && (
                <div>
                  <OLFormCheckbox
                    id="print-setup-chapters"
                    label={t('print_setup_chapters_right')}
                    checked={wanted.twoSides && wanted.chaptersRight}
                    disabled={!wanted.twoSides}
                    onChange={event =>
                      change({ chaptersRight: event.target.checked })
                    }
                  />
                  {!wanted.twoSides && (
                    <p className="print-setup-quiet print-setup-under">
                      {t('print_setup_chapters_two_sides')}
                    </p>
                  )}
                </div>
              )}
              <ProofChoices
                proof={wanted.proof}
                onChange={proof => change({ proof })}
              />
            </div>
            <div className="print-setup-result">
              <OpenPages setup={wanted} hasChapters={info.hasChapters} />
              <section aria-live="polite">
                <h3>{t('print_setup_what_changes')}</h3>
                {shown.length === 0 ? (
                  <p className="print-setup-quiet">
                    {t('print_setup_nothing')}
                  </p>
                ) : (
                  <pre className="print-setup-diff" tabIndex={0}>
                    {shown.map((line, index) => (
                      <code key={index} data-kind={line.kind}>
                        <span className="visually-hidden">
                          {line.kind === 'new'
                            ? t('print_setup_line_new')
                            : t('print_setup_line_gone')}
                        </span>
                        {line.text}
                      </code>
                    ))}
                  </pre>
                )}
              </section>
            </div>
          </div>
        )}
      </OLModalBody>
      <OLModalFooter>
        <OLButton variant="secondary" onClick={onCancel}>
          {isReadable ? t('cancel') : t('close')}
        </OLButton>
        {isReadable && (
          <OLButton
            variant="primary"
            disabled={shown.length === 0}
            onClick={() =>
              wanted && onApply(now => applyPrintSetup(now, wanted, more))
            }
          >
            {t('print_setup_apply')}
          </OLButton>
        )}
      </OLModalFooter>
    </OLModal>
  )
}

function Presets({
  wanted,
  hasChapters,
  onPick,
}: {
  wanted: PrintSetup
  hasChapters: boolean
  onPick: (part: Partial<PrintSetup>) => void
}) {
  const { t } = useTranslation()
  const names = {
    screen: t('print_setup_for_screen'),
    staples: t('print_setup_for_staples'),
    spiral: t('print_setup_for_spiral'),
    book: t('print_setup_for_book'),
  }
  return (
    <div
      className="print-setup-presets"
      role="group"
      aria-label={t('print_setup_presets')}
    >
      {PRESETS.map(({ id, setup }) => {
        const isOn =
          wanted.twoSides === setup.twoSides &&
          wanted.binding === setup.binding &&
          (!hasChapters ||
            !setup.twoSides ||
            wanted.chaptersRight === setup.chaptersRight)
        return (
          <button
            key={id}
            type="button"
            aria-pressed={isOn}
            // where chapters begin makes no difference on one side
            onClick={() =>
              onPick(
                setup.twoSides
                  ? setup
                  : { twoSides: false, binding: setup.binding }
              )
            }
          >
            {names[id]}
          </button>
        )
      })}
    </div>
  )
}

function Sides({
  twoSides,
  onChange,
}: {
  twoSides: boolean
  onChange: (twoSides: boolean) => void
}) {
  const { t } = useTranslation()
  return (
    <div
      className="print-setup-sides"
      role="radiogroup"
      aria-label={t('print_setup_sides')}
    >
      {[false, true].map(value => (
        <label key={String(value)}>
          <input
            type="radio"
            name="print-setup-sides"
            checked={twoSides === value}
            onChange={() => onChange(value)}
          />
          <span>
            <strong>
              {value ? t('print_setup_two_sides') : t('print_setup_one_side')}
            </strong>
            <small>
              {value
                ? t('print_setup_two_sides_text')
                : t('print_setup_one_side_text')}
            </small>
          </span>
        </label>
      ))}
    </div>
  )
}

function Binding({
  binding,
  onChange,
}: {
  binding: number | null
  onChange: (binding: number) => void
}) {
  const { t } = useTranslation()
  const shown =
    binding === null
      ? t('print_setup_binding_custom')
      : binding === 0
        ? t('print_setup_binding_none')
        : `${binding} mm`
  return (
    <div className="print-setup-binding">
      <label htmlFor="print-setup-binding">
        <strong>{t('print_setup_binding')}</strong>
        <output htmlFor="print-setup-binding">{shown}</output>
      </label>
      <input
        id="print-setup-binding"
        type="range"
        min={0}
        max={Math.max(MAX_BINDING, binding ?? 0)}
        step={1}
        value={binding ?? 0}
        aria-valuetext={shown}
        onChange={event => onChange(Number(event.target.value))}
      />
      <p className="print-setup-quiet">{t('print_setup_binding_text')}</p>
    </div>
  )
}

function ProofChoices({
  proof,
  onChange,
}: {
  proof: Proof | null
  onChange: (proof: Proof | null) => void
}) {
  const { t } = useTranslation()
  const parts: { id: 'margin' | 'spacing' | 'numbers'; label: string }[] = [
    { id: 'margin', label: t('print_setup_proof_margin') },
    { id: 'spacing', label: t('print_setup_proof_spacing') },
    { id: 'numbers', label: t('print_setup_proof_numbers') },
  ]
  const pictures: { value: Proof['pictures']; label: string }[] = [
    { value: 'colour', label: t('print_setup_pictures_colour') },
    { value: 'grey', label: t('print_setup_pictures_grey') },
    { value: 'frames', label: t('print_setup_pictures_frames') },
  ]
  return (
    <div className={classNames('print-setup-proof', { 'is-on': proof })}>
      <OLFormCheckbox
        id="print-setup-proof"
        label={t('print_setup_proof')}
        checked={proof !== null}
        onChange={event =>
          onChange(event.target.checked ? DEFAULT_PROOF : null)
        }
      />
      <p className="print-setup-quiet print-setup-under">
        {t('print_setup_proof_text')}
      </p>
      {proof && (
        <div className="print-setup-under print-setup-parts">
          {parts.map(({ id, label }) => (
            <OLFormCheckbox
              key={id}
              id={`print-setup-proof-${id}`}
              label={label}
              checked={proof[id]}
              onChange={event =>
                onChange({ ...proof, [id]: event.target.checked })
              }
            />
          ))}
          <Pictures>
            {pictures.map(({ value, label }) => (
              <label key={value}>
                <input
                  type="radio"
                  name="print-setup-pictures"
                  checked={proof.pictures === value}
                  onChange={() => onChange({ ...proof, pictures: value })}
                />
                <span>{label}</span>
              </label>
            ))}
          </Pictures>
        </div>
      )}
    </div>
  )
}

function Pictures({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  return (
    <div
      className="print-setup-pictures"
      role="radiogroup"
      aria-label={t('print_setup_pictures')}
    >
      <span>{t('print_setup_pictures')}</span>
      <div>{children}</div>
    </div>
  )
}
