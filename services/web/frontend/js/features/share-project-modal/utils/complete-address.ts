import { isValidEmail } from '@/shared/utils/email'

const isForStudents = (domain: string) => domain.startsWith('students.')

/**
 * The addresses that a name typed without its domain, or with an unfinished
 * one, may stand for. The likeliest comes first.
 *
 * `guess` is the address to take when nobody chooses: a name with a digit is a
 * roll number, so a student's, and any other name is not. It is null when the
 * domain for that is not known, or when a typed "@..." fits several domains.
 */
export function completeAddress(text: string, domains: string[] = []) {
  const [name, typedDomain, ...rest] = text.trim().split('@')

  // "*.example.com" stands for domains that nobody has named
  if (!name || rest.length > 0 || domains.some(d => d.includes('*'))) {
    return { addresses: [], guess: null }
  }

  const student = /\d/.test(name)
  const isLikely = (domain: string) => isForStudents(domain) === student
  const addresses = [
    ...domains.filter(isLikely),
    ...domains.filter(domain => !isLikely(domain)),
  ]
    .filter(domain => domain.startsWith(typedDomain?.toLowerCase() ?? ''))
    .map(domain => `${name}@${domain}`)
    .filter(isValidEmail)

  const isCertain = typedDomain
    ? addresses.length === 1
    : domains.some(isLikely)
  return { addresses, guess: (isCertain && addresses[0]) || null }
}
