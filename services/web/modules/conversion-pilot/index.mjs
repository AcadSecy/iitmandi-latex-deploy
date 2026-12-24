import Path from 'node:path'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import { addOptionalCleanupHandlerAfterDrainingConnections } from '../../app/src/infrastructure/GracefulShutdown.mjs'
import {
  publicSettings,
  readConversionPilotSettings,
} from './app/src/ConversionPilotSettings.mjs'

/** @import { WebModule } from "../../types/web-module" */

// The conversion pilot (#91): turn a PDF, a scan or a photo into an editable
// LaTeX draft, reviewed beside the original before a project is made from it. Off
// unless CONVERSION_PILOT_ENABLED=true. The same draft becomes a Word file when
// PDF_TO_WORD_ENABLED=true. See doc/testing/conversion-pilot-143-144.md.

const settings = readConversionPilotSettings(process.env, {
  maxUploadSize: Settings.maxUploadSize,
  warn: message => logger.warn({}, `conversion pilot: ${message}`),
})

/** @type {WebModule} */
let ConversionPilotModule = {}

if (settings.enabled) {
  const [
    { ConversionJobManager },
    { createController },
    { createRouter },
    { createSandboxClient },
    { createWordClient },
  ] = await Promise.all([
    import('./app/src/ConversionJobManager.mjs'),
    import('./app/src/ConversionPilotController.mjs'),
    import('./app/src/ConversionPilotRouter.mjs'),
    import('./app/src/SandboxClient.mjs'),
    import('./app/src/WordClient.mjs'),
  ])
  const jobs = new ConversionJobManager({
    settings,
    scratchRoot: Path.join(Settings.path.dumpFolder, 'conversion-pilot'),
    appName: Settings.appName,
    convert: createSandboxClient(Settings.apis.clsi.url),
    makeWord: createWordClient(Settings.apis.clsi.url),
    logger,
  })
  await jobs.prepare()
  // Stop running conversions and delete every job's scratch when the app stops
  addOptionalCleanupHandlerAfterDrainingConnections(
    'conversion pilot jobs',
    () => jobs.shutdown()
  )
  Settings.conversionPilot = publicSettings(settings)
  ConversionPilotModule = {
    router: createRouter(createController(jobs, settings), settings),
  }
  logger.info(
    { latex: settings.latex, word: settings.word },
    'conversion pilot enabled'
  )
}

export default ConversionPilotModule
