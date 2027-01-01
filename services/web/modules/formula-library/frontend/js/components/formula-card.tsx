import { KeyboardEvent, memo } from 'react'
import { useTranslation } from 'react-i18next'
import { Star } from '@phosphor-icons/react'
import type { Formula } from '../formula'
import Math, { TextWithMath } from './math'
import { useSeen } from './use-seen'

/** One formula of the list: a press shows it, the star keeps it */
function FormulaCard({
  formula,
  selected,
  isFavourite,
  onSelect,
  onInsert,
  onFavourite,
}: {
  formula: Formula
  selected: boolean
  isFavourite: boolean
  onSelect: (formula: Formula) => void
  onInsert: (formula: Formula) => void
  onFavourite: (id: string) => void
}) {
  const { t } = useTranslation()
  const { isSeen, ref } = useSeen()
  const { id, name, tex, where } = formula

  // the arrow keys go from one formula to the next
  const move = (event: KeyboardEvent<HTMLButtonElement>) => {
    const down = event.key === 'ArrowDown'
    if (!down && event.key !== 'ArrowUp') return
    event.preventDefault()
    const all = [
      ...document.querySelectorAll<HTMLElement>('.formula-library-choose'),
    ]
    const next = all[all.indexOf(event.currentTarget) + (down ? 1 : -1)]
    if (next) next.focus()
    else if (!down) document.getElementById('formula-library-search')?.focus()
  }

  return (
    <li className="formula-library-card" data-selected={selected} ref={ref}>
      <button
        type="button"
        className="formula-library-choose"
        aria-pressed={selected}
        aria-label={name}
        data-formula={id}
        onClick={() => onSelect(formula)}
        onDoubleClick={() => onInsert(formula)}
        onKeyDown={move}
      >
        <span className="formula-library-name">{name}</span>
        <span className="formula-library-formula">
          {isSeen && <Math tex={tex} display />}
        </span>
        <span className="formula-library-where">
          {isSeen ? <TextWithMath text={where} /> : where.replace(/\$/g, '')}
        </span>
      </button>
      <button
        type="button"
        className="formula-library-star"
        aria-pressed={isFavourite}
        aria-label={t(
          isFavourite ? 'formula_library_forget' : 'formula_library_keep',
          { name }
        )}
        title={t(
          isFavourite ? 'formula_library_forget' : 'formula_library_keep',
          { name }
        )}
        onClick={() => onFavourite(id)}
      >
        <Star weight={isFavourite ? 'fill' : 'regular'} size={18} />
      </button>
    </li>
  )
}

export default memo(FormulaCard)
