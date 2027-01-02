import { memo } from 'react'
import { useTranslation } from 'react-i18next'
import { LETTER_GROUPS } from '../letters'

const TITLES = {
  vowels: 'hindi_typing_vowels',
  consonants: 'hindi_typing_consonants',
  joined: 'hindi_typing_joined',
  signs: 'hindi_typing_signs',
} as const

/** The letters with the keys that type them. A tap types the keys. */
function LetterPicture({ onKeys }: { onKeys: (keys: string) => void }) {
  const { t } = useTranslation()
  return (
    <div className="hindi-typing-letters">
      {LETTER_GROUPS.map(({ id, letters }) => (
        <section key={id} className={`hindi-typing-group-${id}`}>
          <h3>{t(TITLES[id])}</h3>
          <ul>
            {letters.map(({ letter, keys }) => (
              <li key={letter}>
                <button
                  type="button"
                  // the cursor stays in the typing field
                  onPointerDown={event => event.preventDefault()}
                  onMouseDown={event => event.preventDefault()}
                  onClick={() => onKeys(keys[0])}
                  aria-label={t('hindi_typing_letter_keys', {
                    letter,
                    keys: keys.join(', '),
                  })}
                >
                  <span lang="hi" aria-hidden="true">
                    {/^[\u0900-\u0903\u094d]/.test(letter)
                      ? `\u25cc${letter}`
                      : letter}
                  </span>
                  <kbd aria-hidden="true">{keys.join('  ')}</kbd>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export default memo(LetterPicture)
