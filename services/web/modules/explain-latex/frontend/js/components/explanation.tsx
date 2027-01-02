import { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Lightbulb } from '@phosphor-icons/react'
import { explainValue } from '../content/values'
import type { Info } from '../entry'
import { ctanPage, packageInfo } from '../preamble-lines'
import type { Kind, OwnDefinition, Value } from '../read-latex'

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

const SHOWN: Record<string, [string, string]> = {
  star: ['', ''],
  optional: ['[', ']'],
  needed: ['{', '}'],
  angle: ['<', '>'],
  round: ['(', ')'],
}

/** What each argument is, with what the student wrote there */
export function ValueList({ values, pkg }: { values: Value[]; pkg?: string }) {
  const { t } = useTranslation()
  if (values.length === 0) return null
  return (
    <dl className="explain-latex-values">
      {values.map(({ info, text }, i) => {
        const [open, close] = info ? SHOWN[info.kind] : ['{', '}']
        const details = info ? explainValue(info.value, text, pkg) : []
        const long = text.length > 120
        return (
          <div key={i}>
            <dt>
              <code>
                {open}
                {long ? `${text.slice(0, 120)} …` : text}
                {close}
              </code>
            </dt>
            <dd>
              {!info
                ? t('explain_latex_argument')
                : capital(info.about) || t('explain_latex_star')}
              <DetailList details={details} whole={text} />
            </dd>
          </div>
        )
      })}
    </dl>
  )
}

/** The parts of one value; a single part needs no list */
export function DetailList({
  details,
  whole,
}: {
  details: { code: string; about: string }[]
  whole?: string
}) {
  const useful = details.filter(({ about }) => about !== '')
  if (useful.length === 0) return null
  if (useful.length === 1 && useful[0].code === whole?.trim()) {
    return <span className="explain-latex-detail">: {useful[0].about}</span>
  }
  return (
    <ul className="explain-latex-details">
      {useful.map(({ code, about }, i) => (
        <li key={i}>
          <code>{code}</code> {about}
        </li>
      ))}
    </ul>
  )
}

function Tip({ children }: { children: ReactNode }) {
  return (
    <p className="explain-latex-tip">
      <Lightbulb size={18} weight="fill" aria-hidden="true" />
      <span>{children}</span>
    </p>
  )
}

/** Where a command comes from */
function FromPackage({ name }: { name: string }) {
  const { t } = useTranslation()
  const info = packageInfo.get(name)
  const page = ctanPage(name)
  return (
    <p className="explain-latex-from">
      {t('explain_latex_from_package')} <code>{`\\usepackage{${name}}`}</code>
      {info && <> {info.what}</>}
      {page && (
        <>
          {' '}
          {t('explain_latex_more')} <span className="text-nowrap">{page}</span>
        </>
      )}
    </p>
  )
}

/** The card about one command, environment or sign */
export default function Explanation({
  kind,
  name,
  info,
  source,
  values,
  own,
}: {
  kind: Kind
  name: string
  info: Info | undefined
  source?: string
  values?: Value[]
  own?: OwnDefinition
}) {
  const { t } = useTranslation()
  const title = kind === 'command' ? `\\${name}` : name
  return (
    <article className="explain-latex-card">
      <h3>
        <code>{title}</code>
        <span>
          {t(
            kind === 'command'
              ? 'explain_latex_command'
              : kind === 'environment'
                ? 'explain_latex_environment'
                : 'explain_latex_sign'
          )}
        </span>
      </h3>
      {own && (
        <div className="explain-latex-own">
          <p>
            {t(
              info ? 'explain_latex_own_changed' : 'explain_latex_own_command',
              { file: own.path, line: own.line }
            )}
          </p>
          <pre>
            <code>{own.source}</code>
          </pre>
        </div>
      )}
      {info ? (
        <p className="explain-latex-what">{info.what}</p>
      ) : (
        !own && <p>{t('explain_latex_unknown')}</p>
      )}
      {source !== undefined && (values?.length ?? 0) > 0 && (
        <section>
          <h4>{t('explain_latex_yours')}</h4>
          <pre>
            <code>{source}</code>
          </pre>
          <ValueList values={values!} />
        </section>
      )}
      {info && !(values && values.length > 0) && info.args.length > 0 && (
        <section>
          <h4>{t('explain_latex_arguments')}</h4>
          <ul className="explain-latex-details">
            {info.args.map(({ kind, about }, i) => (
              <li key={i}>
                <code>{kind === 'star' ? '*' : SHOWN[kind].join(' … ')}</code>{' '}
                {about || t('explain_latex_star')}
                {kind === 'optional' && ` (${t('explain_latex_optional')})`}
              </li>
            ))}
          </ul>
        </section>
      )}
      {info && (
        <section>
          <h4>{t('explain_latex_example')}</h4>
          <pre>
            <code>{info.example}</code>
          </pre>
        </section>
      )}
      {info?.tip && <Tip>{info.tip}</Tip>}
      {info?.pkg && <FromPackage name={info.pkg} />}
    </article>
  )
}

/** The card about a package */
export function PackageExplanation({ name }: { name: string }) {
  const { t } = useTranslation()
  const info = packageInfo.get(name)
  const page = ctanPage(name)
  return (
    <article className="explain-latex-card">
      <h3>
        <code>{name}</code>
        <span>{t('explain_latex_package')}</span>
      </h3>
      <p className="explain-latex-what">
        {info?.what ?? t('explain_latex_unknown_package')}
      </p>
      <section>
        <h4>{t('explain_latex_example')}</h4>
        <pre>
          <code>{`\\usepackage{${name}}`}</code>
        </pre>
      </section>
      {info?.tip && <Tip>{info.tip}</Tip>}
      {page && (
        <p className="explain-latex-from">
          {t('explain_latex_more')} {page}
        </p>
      )}
    </article>
  )
}
