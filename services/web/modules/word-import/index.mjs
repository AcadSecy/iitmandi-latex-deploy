import Path from 'node:path'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'

/** @import { WebModule } from "../../types/web-module" */

// Import of Word files as LaTeX projects (#92). Off unless
// ENABLE_WORD_IMPORT=true, here and in CLSI, which converts the files in a
// container; see services/clsi/word-import/README.md.

/** @type {WebModule} */
let WordImportModule = {}

if (Settings.enableWordImport) {
  const [{ WordImportStore }, { createController }, { createRouter }] =
    await Promise.all([
      import('./app/src/WordImportStore.mjs'),
      import('./app/src/WordImportController.mjs'),
      import('./app/src/WordImportRouter.mjs'),
    ])
  const store = new WordImportStore(
    Path.join(Settings.path.dumpFolder, 'word-import')
  )
  WordImportModule = {
    router: createRouter(createController(store), store),
  }
  logger.info({}, 'Word import enabled')
}

export default WordImportModule
