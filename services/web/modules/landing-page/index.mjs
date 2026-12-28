import logger from '@overleaf/logger'

/** @import { WebModule } from "../../types/web-module" */

/** @type {WebModule} */
let LandingPageModule = {}

// Off by default: without it, the site's address leads to the login page
if (process.env.LANDING_PAGE_ENABLED === 'true') {
  logger.debug({}, 'Enabling landing page module')

  const { default: router } = await import('./app/src/LandingPageRouter.mjs')
  LandingPageModule = { router }
}

export default LandingPageModule
