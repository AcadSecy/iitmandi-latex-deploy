import { isValidEmail } from '@/shared/utils/email'

const isForStudents = (domain: string) => domain.startsWith('students.')

function normalizeDomains(domains: string[] = []): string[] {
  if (domains.some(d => d.includes('*'))) {
    return []
  }
  return [...new Set(domains.map(d => d.trim().toLowerCase()).filter(Boolean))]
}

/**
 * Whether the configured domains can be used to complete a name. Empty lists
 * and wildcards such as "*.example.com" do not name concrete addresses.
 */
export function hasInviteEmailDomains(domains?: string[]): domains is string[] {
  return normalizeDomains(domains).length > 0
}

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
  const normalizedDomains = normalizeDomains(domains)

  // "*.example.com" stands for domains that nobody has named
  if (!name || rest.length > 0 || normalizedDomains.length === 0) {
    return { addresses: [], guess: null }
  }

  const student = /\d/.test(name)
  const isLikely = (domain: string) => isForStudents(domain) === student
  const addresses = [
    ...normalizedDomains.filter(isLikely),
    ...normalizedDomains.filter(domain => !isLikely(domain)),
  ]
    .filter(domain => domain.startsWith(typedDomain?.toLowerCase() ?? ''))
    .map(domain => `${name}@${domain}`)
    .filter(isValidEmail)

  const isCertain = typedDomain
    ? addresses.length === 1
    : normalizedDomains.some(isLikely)
  return { addresses, guess: (isCertain && addresses[0]) || null }
}
