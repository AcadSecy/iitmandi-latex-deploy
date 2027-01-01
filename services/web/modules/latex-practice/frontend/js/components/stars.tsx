import { Star } from '@phosphor-icons/react'
import { useTranslation } from 'react-i18next'
import classNames from 'classnames'

export default function Stars({
  stars,
  size = 14,
}: {
  stars: number
  size?: number
}) {
  const { t } = useTranslation()
  return (
    <span className="latex-practice-stars">
      <span className="visually-hidden">
        {t('latex_practice_stars', { stars })}
      </span>
      {[1, 2, 3].map(star => (
        <Star
          key={star}
          aria-hidden="true"
          size={size}
          weight={star <= stars ? 'fill' : 'regular'}
          className={classNames({ 'latex-practice-star-won': star <= stars })}
        />
      ))}
    </span>
  )
}
