import { memo, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { Cell, Output } from '../notebook'
import type { Table } from '../html-table'
import type { PictureState } from '../pictures'
import { colours } from '../code-colours'
import { Choice, previewSource, tableId } from '../write-notebook'
import { parseMarkdown } from '../../../../text-converter/frontend/js/markdown'
import { plainInline } from '../../../../text-converter/frontend/js/model'
import BlockView from './block-view'

const CODE_LINES = 12
const RESULT_LINES = 8
const TABLE_ROWS = 5
const TABLE_COLUMNS = 12

/** Whether a part is, or has been, close to what can be seen */
function useNear() {
  const ref = useRef<HTMLDivElement>(null)
  const [isNear, setNear] = useState(typeof IntersectionObserver !== 'function')
  useEffect(() => {
    if (isNear || !ref.current) return
    const observer = new IntersectionObserver(
      entries => {
        if (entries.some(({ isIntersecting }) => isIntersecting)) setNear(true)
      },
      { rootMargin: '600px' }
    )
    observer.observe(ref.current)
    return () => observer.disconnect()
  }, [isNear])
  return { ref, isNear }
}

function firstWords(cell: Cell) {
  const line =
    cell.kind === 'code'
      ? cell.source.split('\n').find(line => line.trim())
      : plainInline(
          parseMarkdown(cell.source)
            .blocks.flatMap(block =>
              'children' in block ? [block.children] : []
            )
            .find(nodes => plainInline(nodes).trim()) ?? []
        )
  return (line ?? '').trim().slice(0, 60)
}

export type CellCardProps = {
  cell: Cell
  number: number
  choice: Choice
  captions: Record<string, string>
  pictures: Map<string, PictureState>
  pictureUrl: (id: string) => string | undefined
  onChoice: (id: string, choice: Choice) => void
  onCaption: (id: string, caption: string) => void
}

function CellCard({
  cell,
  number,
  choice,
  captions,
  pictures,
  pictureUrl,
  onChoice,
  onCaption,
}: CellCardProps) {
  const { t } = useTranslation()
  const { ref, isNear } = useNear()
  const words = useMemo(() => firstWords(cell), [cell])
  const isCode = cell.kind === 'code'
  const hasCode = isCode && cell.source.trim() !== ''
  const hasOutput = cell.outputs.length > 0
  const change = (part: Partial<Choice>) =>
    onChoice(cell.id, { ...choice, ...part })
  return (
    <li className="notebook-import-cell" data-on={choice.on || undefined}>
      <div className="notebook-import-cell-head">
        <label>
          <input
            type="checkbox"
            checked={choice.on}
            aria-label={
              isCode
                ? t('notebook_import_use_code', { number, words })
                : t('notebook_import_use_text', { number, words })
            }
            onChange={event => change({ on: event.target.checked })}
          />
          <span>
            {isCode ? t('notebook_import_code') : t('notebook_import_text')}
          </span>
        </label>
        {choice.on && hasCode && (hasOutput || !choice.code) && (
          <div className="notebook-import-parts">
            <label>
              <input
                type="checkbox"
                checked={choice.code}
                onChange={event => change({ code: event.target.checked })}
              />
              {t('notebook_import_show_code')}
            </label>
            {hasOutput && (
              <label>
                <input
                  type="checkbox"
                  checked={choice.output}
                  onChange={event => change({ output: event.target.checked })}
                />
                {t('notebook_import_show_results')}
              </label>
            )}
          </div>
        )}
      </div>
      <div ref={ref} className="notebook-import-preview">
        {!isNear ? (
          <p className="notebook-import-later">{words}</p>
        ) : isCode ? (
          <>
            {hasCode && (
              <div data-out={!choice.code || undefined}>
                <CodeView code={cell.source} />
              </div>
            )}
            {hasOutput && (
              <div
                className="notebook-import-outputs"
                data-out={!choice.output || undefined}
              >
                {cell.outputs.map((output, index) => (
                  <OutputView
                    key={index}
                    output={output}
                    id={tableId(cell, index)}
                    captions={captions}
                    pictures={pictures}
                    pictureUrl={pictureUrl}
                    canName={choice.on && choice.output}
                    onCaption={onCaption}
                  />
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="notebook-import-text">
            <BlockView
              source={previewSource(cell.source)}
              pictureUrl={pictureUrl}
            />
          </div>
        )}
      </div>
    </li>
  )
}
export default memo(CellCard)

function CodeView({ code }: { code: string }) {
  const { t } = useTranslation()
  const lines = code.split('\n')
  const isLong = lines.length > CODE_LINES + 2
  const pieces = useMemo(
    () => colours(isLong ? lines.slice(0, CODE_LINES).join('\n') : code),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [code, isLong]
  )
  return (
    <pre className="notebook-import-code">
      <code>
        {pieces.map(({ text, kind }, i) =>
          kind ? (
            <span key={i} data-kind={kind}>
              {text}
            </span>
          ) : (
            text
          )
        )}
      </code>
      {isLong && (
        <small>
          {t('notebook_import_more_lines', {
            count: lines.length - CODE_LINES,
          })}
        </small>
      )}
    </pre>
  )
}

function OutputView({
  output,
  id,
  captions,
  pictures,
  pictureUrl,
  canName,
  onCaption,
}: {
  output: Output
  id: string
  captions: Record<string, string>
  pictures: Map<string, PictureState>
  pictureUrl: (id: string) => string | undefined
  canName: boolean
  onCaption: (id: string, caption: string) => void
}) {
  const { t } = useTranslation()
  const caption = (id: string) =>
    canName && (
      <input
        type="text"
        className="form-control form-control-sm"
        placeholder={t('notebook_import_caption_hint')}
        aria-label={t('notebook_import_caption')}
        value={captions[id] ?? ''}
        maxLength={400}
        onChange={event => onCaption(id, event.target.value)}
      />
    )
  switch (output.type) {
    case 'text': {
      const lines = output.text.split('\n')
      const isLong = lines.length > RESULT_LINES + 2
      return (
        <pre
          className="notebook-import-result"
          data-warning={output.isWarning || undefined}
        >
          {(isLong ? lines.slice(0, RESULT_LINES) : lines)
            .map(line => line.slice(0, 400))
            .join('\n')}
          {isLong && (
            <small>
              {t('notebook_import_more_lines', {
                count: lines.length - RESULT_LINES,
              })}
            </small>
          )}
        </pre>
      )
    }
    case 'error':
      return (
        <pre className="notebook-import-result" data-error>
          {`${output.name}: ${output.message}`.slice(0, 500)}
        </pre>
      )
    case 'picture': {
      const url = pictureUrl(output.picture)
      const state = pictures.get(output.picture)
      if (!url) {
        return (
          <p className="notebook-import-lost">
            {state && 'problem' in state && state.problem === 'format'
              ? t('notebook_import_picture_format')
              : t('notebook_import_picture_damaged')}
          </p>
        )
      }
      return (
        <div className="notebook-import-picture">
          <img src={url} alt={t('notebook_import_picture')} />
          {caption(output.picture)}
        </div>
      )
    }
    case 'table':
      return (
        <div>
          <TableView table={output.table} />
          {caption(id)}
        </div>
      )
    case 'latex':
      return (
        <div className="notebook-import-text">
          <BlockView
            source={
              /^\\begin\{(?:tab|long|center)/.test(output.latex)
                ? `\`\`\`\n${output.latex}\n\`\`\``
                : output.latex.replace(/^\$([^$]+)\$$/, '$$$$$1$$$$')
            }
            pictureUrl={pictureUrl}
          />
        </div>
      )
    case 'other':
      return (
        <p className="notebook-import-lost">{t('notebook_import_other')}</p>
      )
  }
}

function TableView({ table }: { table: Table }) {
  const { t } = useTranslation()
  const rows = table.rows.slice(0, TABLE_ROWS)
  const isWide = table.columns > TABLE_COLUMNS
  const more = table.rows.length - rows.length
  return (
    <div className="notebook-import-table">
      <table>
        <thead>
          {table.head.map((row, r) => (
            <tr key={r}>
              {row
                .slice(0, isWide ? TABLE_COLUMNS : undefined)
                .map((cell, c) => (
                  <th key={c} colSpan={cell.span > 1 ? cell.span : undefined}>
                    {cell.text}
                  </th>
                ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r}>
              {row
                .slice(0, isWide ? TABLE_COLUMNS : undefined)
                .map((text, c) =>
                  c < table.labels ? (
                    <th key={c}>{text}</th>
                  ) : (
                    <td key={c}>{text.slice(0, 200)}</td>
                  )
                )}
            </tr>
          ))}
        </tbody>
      </table>
      {(more > 0 || isWide) && (
        <small>
          {t('notebook_import_table_size', {
            rows: table.rows.length,
            columns: table.columns,
          })}
        </small>
      )}
    </div>
  )
}
