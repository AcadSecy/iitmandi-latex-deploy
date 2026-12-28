import Path from 'node:path'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import LandingPageFiles from './LandingPageFiles.mjs'

const VIEW = Path.resolve(import.meta.dirname, '../views/landing-page')

function landingPage(req, res, next) {
  if (SessionManager.isUserLoggedIn(req.session)) {
    // HomeController sends them to their projects
    return next()
  }
  // The same address answers differently after a login, so a kept copy of this
  // page must not be shown again without asking the server
  res.setHeader('Cache-Control', 'private, no-cache')
  res.render(VIEW, {
    pictures: LandingPageFiles.getPictures(),
    sourceLines: LandingPageFiles.getSourceLines(),
  })
}

export default { landingPage }
