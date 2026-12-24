const BRACKETED = /<\s*(?:mailto:)?([^<>\s]+@[^<>\s]+?)\s*>/gi
const BEFORE = /^(?:mailto:|["'“‘([<])+/i
const AFTER = /[.:!?"'”’)\]>]+$/

/**
 * The email addresses in a text that was copied from elsewhere: a list, a
 * sentence, or names with addresses as mail programs give them, for example
 * "Asha Rao" <asha@example.com>. Each address comes once.
 */
export function pastedAddresses(text: string): string[] {
  const addresses = new Map<string, string>()

  for (const part of text.split(/[\r\n,;]+/)) {
    const bracketed = [...part.matchAll(BRACKETED)].map(([, email]) => email)
    const words = bracketed.length ? bracketed : part.split(/\s+/)
    for (const word of words) {
      const address = word.replace(BEFORE, '').replace(AFTER, '')
      const key = address.toLowerCase()
      if (address.includes('@') && !addresses.has(key)) {
        addresses.set(key, address)
      }
    }
  }

  return [...addresses.values()]
}
