// The page of one person, drawn with the same sizes as in the file
import { ReactNode, useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  COLOURS,
  linesOf,
  paragraphsOf,
  Plan,
  signersOf,
  wordsFor,
} from '../designs'

/** Words that get smaller until they fit, like \fit in the file */
function Fit({
  width,
  className,
  children,
}: {
  /** in millimetres */
  width: number
  className?: string
  children: string
}) {
  const outer = useRef<HTMLSpanElement>(null)
  const inner = useRef<HTMLSpanElement>(null)
  const [scale, setScale] = useState(1)
  useLayoutEffect(() => {
    const room = outer.current?.clientWidth ?? 0
    const wanted = (inner.current?.offsetWidth ?? 0) / scale
    const next = room && wanted > room ? room / wanted : 1
    if (Math.abs(next - scale) > 0.005) setScale(next)
  }, [children, scale, width])
  return (
    <span
      ref={outer}
      className={`mail-merge-fit ${className ?? ''}`}
      style={{ width: `calc(${width} * var(--mm))` }}
    >
      <span ref={inner} style={{ fontSize: `${scale}em` }}>
        {children || '\u00a0'}
      </span>
    </span>
  )
}

const Lines = ({ lines }: { lines: string[] }) => (
  <>
    {lines.map((line, i) => (
      <span key={i} className="mail-merge-line">
        {line}
      </span>
    ))}
  </>
)

function Certificate({
  plan,
  row,
  logoUrl,
}: {
  plan: Plan
  row: string[]
  logoUrl: string | null
}) {
  const { words, design, rank, name } = plan
  const say = (text: string) => wordsFor(text, plan, row)
  const signers = signersOf(words.signers)
  const width = signers.length > 3 ? 54 : 62
  return (
    <div className="mail-merge-certificate">
      <Border />
      <div className="mail-merge-inside">
        {plan.logo && <Logo url={logoUrl} path={plan.logo} />}
        {words.organiser.trim() && (
          <Fit width={249} className="organiser">
            {say(words.organiser)}
          </Fit>
        )}
        <i data-stretch="1" />
        <Fit width={249} className="title">
          {say(words.title)}
        </Fit>
        <hr />
        {design === 'rank' && rank != null && (
          <span className="rank">{row[rank] || '\u00a0'}</span>
        )}
        <i data-stretch="1" />
        {words.lead.trim() && <p className="above-name">{say(words.lead)}</p>}
        <Fit width={210} className="name">
          {row[name]}
        </Fit>
        <div className="text">
          {paragraphsOf(words.text).map((lines, i) => (
            <p key={i}>
              <Lines lines={lines.map(say)} />
            </p>
          ))}
        </div>
        <i data-stretch="2" />
        {signers.length > 0 && (
          <div className="signers">
            {signers.map((signer, i) => (
              <div
                key={i}
                style={{ width: `calc(${width} * var(--mm))` }}
                className="signer"
              >
                <Fit width={width}>{say(signer.name)}</Fit>
                <Fit width={width} className="role">
                  {say(signer.role)}
                </Fit>
              </div>
            ))}
          </div>
        )}
        {words.date.trim() && <p className="date">{say(words.date)}</p>}
      </div>
    </div>
  )
}

function Border() {
  const corners = [
    [10, 10, 0],
    [287, 10, 90],
    [287, 200, 180],
    [10, 200, 270],
  ]
  return (
    <svg viewBox="0 0 297 210" aria-hidden>
      <rect x="10" y="10" width="277" height="190" strokeWidth="1.6" />
      <rect x="13.5" y="13.5" width="270" height="183" strokeWidth="0.3" />
      {corners.map(([x, y, angle]) => (
        <g key={angle} transform={`translate(${x} ${y}) rotate(${angle})`}>
          <path d="M0 0H16A16 16 0 0 1 0 16Z" />
          <path className="arc" d="M12.5 0A12.5 12.5 0 0 1 0 12.5" />
        </g>
      ))}
    </svg>
  )
}

function Logo({ url, path }: { url: string | null; path: string }) {
  // a PDF has no picture here
  return url ? (
    <img className="logo" src={url} alt="" />
  ) : (
    <span className="logo no-picture">{path.split('/').at(-1)}</span>
  )
}

function Tags({
  plan,
  rows,
  logoUrl,
  selected,
}: {
  plan: Plan
  rows: string[][]
  logoUrl: string | null
  selected: number
}) {
  const { words, below, name, logo } = plan
  return (
    <div className="mail-merge-tags">
      {rows.map((row, i) => (
        <div key={i} data-selected={i === selected || undefined}>
          <div className="band">
            {logo && <Logo url={logoUrl} path={logo} />}
            <Fit width={logo ? 56 : 80}>{wordsFor(words.event, plan, row)}</Fit>
          </div>
          <div className="who">
            <Fit width={80} className="name">
              {row[name]}
            </Fit>
            {below.map(column => (
              <Fit key={column} width={80}>
                {row[column]}
              </Fit>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

function Letter({
  plan,
  row,
  logoUrl,
}: {
  plan: Plan
  row: string[]
  logoUrl: string | null
}) {
  const { words, logo } = plan
  const say = (text: string) => wordsFor(text, plan, row)
  const [closing, ...signer] = linesOf(words.closing)
  return (
    <div className="mail-merge-letter">
      {logo && <Logo url={logoUrl} path={logo} />}
      <p className="from">
        <Lines
          lines={[...linesOf(words.from), ...linesOf(words.date)].map(say)}
        />
      </p>
      <p className="to">
        <Lines lines={linesOf(words.to).map(say).filter(Boolean)} />
      </p>
      {words.subject.trim() && <p className="subject">{say(words.subject)}</p>}
      {paragraphsOf(words.letter).map((lines, i) => (
        <p key={i}>
          <Lines lines={lines.map(say)} />
        </p>
      ))}
      {closing && <p className="closing">{say(closing)}</p>}
      {signer.length > 0 && (
        <p className="signer">
          <Lines lines={signer.map(say)} />
        </p>
      )}
    </div>
  )
}

/** The page that the person is on; `rows` are the people of that page */
export default function PagePreview({
  plan,
  rows,
  selected,
  logoUrl,
}: {
  plan: Plan
  rows: string[][]
  /** which of them */
  selected: number
  logoUrl: string | null
}) {
  const { t } = useTranslation()
  const row = rows[selected] ?? plan.list.heads.map(() => '')
  const wide = plan.design === 'certificate' || plan.design === 'rank'
  let page: ReactNode
  if (wide) page = <Certificate plan={plan} row={row} logoUrl={logoUrl} />
  else if (plan.design === 'tags') {
    page = (
      <Tags plan={plan} rows={rows} selected={selected} logoUrl={logoUrl} />
    )
  } else page = <Letter plan={plan} row={row} logoUrl={logoUrl} />
  return (
    <div
      className="mail-merge-page"
      data-wide={wide || undefined}
      role="group"
      aria-label={t('mail_merge_picture', { name: row[plan.name] })}
      style={{ '--main': `#${COLOURS[plan.colour]}` } as React.CSSProperties}
    >
      <div className="mail-merge-paper">{page}</div>
    </div>
  )
}
