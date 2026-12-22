// Decides who a provider's answer stands for. Kept free of app imports.

export function isAllowedDomain(email, allowedDomains) {
  return isHostedDomain(email.split('@')[1], allowedDomains)
}

function isHostedDomain(domain, allowedDomains) {
  if (!allowedDomains) return true
  return allowedDomains.some(pattern =>
    pattern.startsWith('*.')
      ? domain.endsWith(`.${pattern.slice(2)}`)
      : domain === pattern
  )
}

/**
 * The verified address in a profile, in lower case, or null if the provider
 * gives none, has not verified it, or its domain may not sign in here.
 *
 * Anyone can make a personal Google account on an address they could once read,
 * and keep it after losing the mailbox. Only a Workspace account carries "hd",
 * its organisation's domain: requireHostedDomain refuses all others.
 */
export function verifiedEmail(profile, allowedDomains, requireHostedDomain) {
  const claims = profile?._json
  if (typeof claims?.email !== 'string') return null
  // Some providers send the claim as a string
  if (claims.email_verified !== true && claims.email_verified !== 'true') {
    return null
  }
  if (
    requireHostedDomain &&
    !(
      typeof claims.hd === 'string' &&
      claims.hd &&
      isHostedDomain(claims.hd.toLowerCase(), allowedDomains)
    )
  ) {
    return null
  }
  const email = claims.email.trim().toLowerCase()
  if (!/^[^@\s]+@[^@\s]+$/.test(email)) return null
  return isAllowedDomain(email, allowedDomains) ? email : null
}
