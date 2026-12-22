import OError from '@overleaf/o-error'

// `reason` goes to the login page as ?signin_error= and picks its message
export class OIDCSignInRefusedError extends OError {
  constructor(reason) {
    super(`OIDC sign-in refused: ${reason}`)
    this.reason = reason
  }
}
