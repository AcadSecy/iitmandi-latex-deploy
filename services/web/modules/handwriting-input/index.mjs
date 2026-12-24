import Settings from '@overleaf/settings'

/** @import { WebModule } from "../../types/web-module" */

/** @type {WebModule} */
let HandwritingInputModule = {}

if (Settings.handwriting?.enabled && Settings.handwriting?.recognizerUrl) {
  const { default: HandwritingRouter } =
    await import('./app/src/HandwritingRouter.mjs')
  HandwritingInputModule = {
    router: HandwritingRouter,
  }
}

export default HandwritingInputModule
