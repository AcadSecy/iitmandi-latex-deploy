const BRACKETED = /<\s*(?:mailto:)?([^<>\s@]+@[^<>\s@]+)\s*>/gi
const BEFORE = /^(?:mailto:|["'“‘([<])+/i
const AFTER = /[.:!?"'”’)\]>।॥]+$/
const INVISIBLE = /[\u061C\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g

/**
 * The email addresses in a text that was copied from elsewhere: a list, a
 * sentence, or names with addresses as mail programs give them, for example
 * "Asha Rao" <asha@example.com>. Each address comes once.
 */
export function pastedAddresses(text: string): string[] {
  const addresses = new Map<string, string>()

  for (const part of text.split(/[\r\n,;]+/)) {
    const expanded = part.replace(BRACKETED, (_, email: string) => ` ${email} `)
    for (const word of expanded.split(/\s+/)) {
      const address = word
        .replace(INVISIBLE, '')
        .replace(BEFORE, '')
        .replace(AFTER, '')
      const key = address.toLowerCase()
      if (/^[^@]+@/.test(address) && !addresses.has(key)) {
        addresses.set(key, address)
      }
    }
  }

  return [...addresses.values()]
}
