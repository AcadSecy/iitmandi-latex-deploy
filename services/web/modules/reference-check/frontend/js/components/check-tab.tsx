import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, CheckCircle } from '@phosphor-icons/react'
import OLButton from '@/shared/components/ol/ol-button'
import type { Place } from '../../../../project-map/frontend/js/read-document'
import { Finding, Kind, KINDS, MINOR, Report } from '../checks'
import { useWords } from './use-words'

const FEW = 8

export function PlaceButton({
  place,
  onOpen,
}: {
  place: Place
  onOpen: (place: Place) => void
}) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      className="reference-check-place"
      title={t('reference_check_open', { place: place.path, line: place.line })}
      onClick={() => onOpen(place)}
    >
      {place.path.split('/').at(-1)}:{place.line}
    </button>
  )
}

function Row({
  finding,
  canFix,
  busy,
  onOpen,
  onFix,
}: {
  finding: Finding
  canFix: boolean
  busy: boolean
  onOpen: (place: Place) => void
  onFix: (findings: Finding[]) => void
}) {
  const { t } = useTranslation()
  const { say } = useWords()
  const { key, about, place, now, better, others, kind, fix } = finding
  const words = say(finding)
  const showsBoth =
    better && ['names', 'pages', 'shouting', 'small'].includes(kind)
  return (
    <li className="reference-check-row">
      <div className="reference-check-what">
        <p>
          <code>{key || '?'}</code>
          {about && <span className="about">{about}</span>}
          <PlaceButton place={place} onOpen={onOpen} />
        </p>
        {words && <p>{words}</p>}
        {kind === 'twice' && now && <p className="title">{now}</p>}
        {others && kind !== 'not-in-bib' && kind !== 'same-key' && (
          <p>
            {others.map(other => (
              <span key={`${other.place.path}:${other.place.line}`}>
                <code>{other.key}</code>{' '}
                <PlaceButton place={other.place} onOpen={onOpen} />{' '}
              </span>
            ))}
          </p>
        )}
        {showsBoth && (
          <p className="reference-check-change">
            <del>{now}</del>
            <ArrowRight size={14} aria-label={t('reference_check_becomes')} />
            <ins>{better}</ins>
          </p>
        )}
      </div>
      {fix && canFix && (
        <OLButton
          variant="secondary"
          size="sm"
          disabled={busy}
          onClick={() => onFix([finding])}
          aria-label={t('reference_check_correct_key', { key })}
        >
          {t('reference_check_correct')}
        </OLButton>
      )}
    </li>
  )
}

function Group({
  kind,
  findings,
  ...rest
}: {
  kind: Kind
  findings: Finding[]
  canFix: boolean
  busy: boolean
  onOpen: (place: Place) => void
  onFix: (findings: Finding[]) => void
}) {
  const { t } = useTranslation()
  const { kinds } = useWords()
  const [showsAll, setShowsAll] = useState(false)
  const shown =
    showsAll || findings.length <= FEW + 2 ? findings : findings.slice(0, FEW)
  const fixable = findings.filter(({ fix }) => fix)
  return (
    <section>
      <header>
        <h3>
          {kinds[kind].name}
          <span className="reference-check-count">{findings.length}</span>
        </h3>
        {rest.canFix && fixable.length > 1 && (
          <OLButton
            variant="link"
            size="sm"
            disabled={rest.busy}
            onClick={() => rest.onFix(fixable)}
          >
            {t('reference_check_correct_all', { count: fixable.length })}
          </OLButton>
        )}
        <p>{kinds[kind].about}</p>
      </header>
      <ul>
        {shown.map(finding => (
          <Row key={finding.id} finding={finding} {...rest} />
        ))}
      </ul>
      {shown.length < findings.length && (
        <OLButton variant="link" size="sm" onClick={() => setShowsAll(true)}>
          {t('reference_check_show_all', { count: findings.length })}
        </OLButton>
      )}
    </section>
  )
}

/** Everything that was found, the worst first */
export default function CheckTab({
  report,
  canFix,
  busy,
  onOpen,
  onFix,
}: {
  report: Report
  canFix: boolean
  busy: boolean
  onOpen: (place: Place) => void
  onFix: (findings: Finding[]) => void
}) {
  const { t } = useTranslation()
  const { findings, sources, files, hasDocument } = report
  const groups = KINDS.map(kind => ({
    kind,
    findings: findings.filter(finding => finding.kind === kind),
  })).filter(({ findings }) => findings.length > 0)
  const main = groups.filter(({ kind }) => !MINOR.has(kind))
  const minor = groups.filter(({ kind }) => MINOR.has(kind))
  const count = main.reduce((sum, group) => sum + group.findings.length, 0)
  const unused = files.filter(({ isLoaded }) => !isLoaded)
  const rest = { canFix, busy, onOpen, onFix }
  return (
    <>
      <div className="reference-check-result" data-clear={!count || undefined}>
        {count === 0 && <CheckCircle size={36} weight="duotone" aria-hidden />}
        <div>
          <h3>
            {count === 0
              ? t('reference_check_clear')
              : t('reference_check_found', { count })}
          </h3>
          <p>
            {t('reference_check_sources', { count: sources.length })}
            {hasDocument &&
              ` ${t('reference_check_cites', { count: report.citeCount })}`}
          </p>
        </div>
      </div>
      {!hasDocument && (
        <p className="reference-check-note">
          {t('reference_check_no_document')}
        </p>
      )}
      {unused.length > 0 && (
        <p className="reference-check-note">
          {t('reference_check_unused_file', {
            count: unused.length,
            files: unused.map(({ path }) => path).join(', '),
          })}
        </p>
      )}
      {main.map(group => (
        <Group key={group.kind} {...group} {...rest} />
      ))}
      {minor.length > 0 && (
        <details open={count === 0 || undefined}>
          <summary>
            {t('reference_check_minor')}
            <span className="reference-check-count">
              {minor.reduce((sum, group) => sum + group.findings.length, 0)}
            </span>
          </summary>
          {minor.map(group => (
            <Group key={group.kind} {...group} {...rest} />
          ))}
        </details>
      )}
    </>
  )
}
