let SAMLAuthenticationController
if (process.env.EXTERNAL_AUTH?.includes('saml')) {
  SAMLAuthenticationController =
    await import('./saml/app/src/SAMLAuthenticationController.mjs')
}
let OIDCAuthenticationController
if (process.env.EXTERNAL_AUTH?.includes('oidc')) {
  OIDCAuthenticationController =
    await import('./oidc/app/src/OIDCAuthenticationController.mjs')
}
export default async function logout(req, res, next) {
  // No user when the session has already ended
  switch (req.user?.externalAuth) {
    case 'saml':
      // Unset when the account signed in before the sign-in method changed
      if (!SAMLAuthenticationController) return next()
      return SAMLAuthenticationController.default.passportLogout(req, res, next)
    case 'oidc':
      if (!OIDCAuthenticationController) return next()
      return OIDCAuthenticationController.default.passportLogout(req, res, next)
    default:
      next()
  }
}
