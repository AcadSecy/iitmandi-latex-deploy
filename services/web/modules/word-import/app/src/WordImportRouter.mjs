import logger from '@overleaf/logger'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import ProjectUploadController from '../../../../app/src/Features/Uploads/ProjectUploadController.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import {
  decodeEncodedUpload,
  multerErrorHandler,
} from '../../../../app/src/infrastructure/Multer.mjs'
import {
  decodeEncodedUploadMetadata,
  finalizeChunkedUpload,
} from '../../../../app/src/infrastructure/UploadBypass.mjs'
import StorageQuotaController from '../../../storage-quota/app/src/StorageQuotaController.mjs'

/**
 * Routes of the Word import; only applied when ENABLE_WORD_IMPORT=true.
 *
 * @param {ReturnType<import('./WordImportController.mjs').createController>} controller
 * @param {import('./WordImportStore.mjs').WordImportStore} store
 */
export function createRouter(controller, store) {
  let applied = false
  const limiter = new RateLimiter('word-import', {
    points: 40,
    duration: 60 * 60,
  })

  return {
    apply(webRouter) {
      // router.mjs applies module routers more than once
      if (applied) return
      applied = true
      logger.debug({}, 'Init Word import module')
      store.startExpiry()
      const login = AuthenticationController.requireLogin()

      webRouter.post(
        '/word-import',
        login,
        RateLimiterMiddleware.rateLimit(limiter),
        ProjectUploadController.multerMiddleware,
        decodeEncodedUpload,
        decodeEncodedUploadMetadata,
        finalizeChunkedUpload,
        controller.convert,
        multerErrorHandler
      )
      // An import counts against the storage quota once it is a project
      webRouter.post(
        '/word-import/:importId/project',
        login,
        StorageQuotaController.checkProjectUpload,
        controller.createProject
      )
      webRouter.post(
        '/word-import/:importId/discard',
        login,
        controller.discard
      )
    },
  }
}
