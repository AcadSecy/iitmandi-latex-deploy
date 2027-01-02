/** The letters with the keys that type them, for the picture and the rules */

export type Letter = { letter: string; keys: string[] }
export type LetterGroup = {
  id: 'vowels' | 'consonants' | 'joined' | 'signs'
  letters: Letter[]
}

const letters = (text: string): Letter[] =>
  text
    .trim()
    .split(/\s+/)
    .map(entry => {
      const [letter, keys] = entry.split('=')
      return { letter, keys: keys.split(',') }
    })

export const LETTER_GROUPS: LetterGroup[] = [
  {
    id: 'vowels',
    letters: letters('अ=a आ=aa,A इ=i ई=ee,I उ=u ऊ=oo,U ऋ=Ri ए=e ऐ=ai ओ=o औ=au'),
  },
  {
    id: 'consonants',
    letters: letters(
      `क=k ख=kh ग=g घ=gh च=ch छ=chh ज=j झ=jh ट=T ठ=Th ड=D ढ=Dh ण=N त=t थ=th द=d ध=dh न=n प=p फ=ph ब=b भ=bh म=m
      य=y र=r ल=l व=v,w श=sh ष=Sh स=s ह=h ड़=R ढ़=Rh ज़=z फ़=f क़=q`
    ),
  },
  {
    id: 'joined',
    letters: letters('क्ष=ksh,x त्र=tr ज्ञ=gy,jn श्र=shr'),
  },
  {
    id: 'signs',
    letters: letters('ं=M ँ=~ ः=H ्=^ ।=| ॥=||'),
  },
]

export const NUKTA = '\u093c'
export const HALANT = '\u094d'

/** Letters with a dot below as the base letter and the dot, as fonts expect */
export const plainNukta = (text: string) =>
  text
    .normalize('NFD')
    // NFD takes these three apart too; they have a letter of their own
    .replace(/न\u093c/g, 'ऩ')
    .replace(/र\u093c/g, 'ऱ')
    .replace(/ळ\u093c/g, 'ऴ')

const DIGITS = '०१२३४५६७८९'
export const hindiDigits = (text: string) =>
  text.replace(/[0-9]/g, digit => DIGITS[Number(digit)])
export const latinDigits = (text: string) =>
  text.replace(/[०-९]/g, digit => String(DIGITS.indexOf(digit)))

// vowel sign and the letter that stands alone
export const VOWELS: Record<string, [string, string]> = {
  a: ['', 'अ'],
  A: ['ा', 'आ'],
  i: ['ि', 'इ'],
  I: ['ी', 'ई'],
  u: ['ु', 'उ'],
  U: ['ू', 'ऊ'],
  R: ['ृ', 'ऋ'],
  e: ['े', 'ए'],
  E: ['ै', 'ऐ'],
  o: ['ो', 'ओ'],
  O: ['ौ', 'औ'],
  '0': ['ॉ', 'ऑ'],
}
