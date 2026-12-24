import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import {
  decodeEncodedUpload,
  multer,
  multerErrorHandler,
  multerUploadHandler,
} from '../../../../app/src/infrastructure/Multer.mjs'
import {
  createFinalizeChunkedUpload,
  decodeEncodedUploadMetadata,
} from '../../../../app/src/infrastructure/UploadBypass.mjs'

/**
 * Routes of the conversion pilot; only applied when CONVERSION_PILOT_ENABLED=true
 * or PDF_TO_WORD_ENABLED=true.
 *
 * @param {ReturnType<import('./ConversionPilotController.mjs').createController>} controller
 * @param {{ maxBytes: number }} settings
 */
export function createRouter(controller, settings) {
  let applied = false
  const uploadLimiter = new RateLimiter('conversion-pilot-upload', {
    points: 30,
    duration: 60 * 60,
  })
  const upload = multerUploadHandler({
    dest: Settings.path.uploadFolder,
    limits: { fileSize: settings.maxBytes, files: 1 },
  }).single('qqfile')

  // A file over the limit is refused before it reaches the worker
  function receiveFile(req, res, next) {
    upload(req, res, error => {
      if (
        error instanceof multer.MulterError &&
        error.code === 'LIMIT_FILE_SIZE'
      ) {
        return res.status(422).json({ error: 'too-large' })
      }
      next(error)
    })
  }

  const finalizeChunkedUpload = createFinalizeChunkedUpload({
    maxBytes: settings.maxBytes,
    tooLargeStatus: 422,
    tooLargeBody: { error: 'too-large' },
  })

  return {
    apply(webRouter) {
      // router.mjs applies module routers more than once
      if (applied) return
      applied = true
      logger.debug({}, 'Init conversion pilot module')
      const login = AuthenticationController.requireLogin()

      webRouter.post(
        '/conversion-pilot/jobs',
        login,
        RateLimiterMiddleware.rateLimit(uploadLimiter),
        receiveFile,
        decodeEncodedUpload,
        decodeEncodedUploadMetadata,
        finalizeChunkedUpload,
        controller.startJob,
        multerErrorHandler
      )
      webRouter.get('/conversion-pilot/jobs/:jobId', login, controller.getJob)
      webRouter.get(
        '/conversion-pilot/jobs/:jobId/pages/:page',
        login,
        controller.getPreview
      )
      webRouter.get(
        '/conversion-pilot/jobs/:jobId/original',
        login,
        controller.getOriginal
      )
      webRouter.get(
        '/conversion-pilot/jobs/:jobId/word',
        login,
        controller.getWord
      )
      webRouter.delete(
        '/conversion-pilot/jobs/:jobId',
        login,
        controller.deleteJob
      )
    },
  }
}
