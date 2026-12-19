import AuthorizationMiddleware from '../Authorization/AuthorizationMiddleware.mjs'
import AuthenticationController from '../Authentication/AuthenticationController.mjs'
import ProjectUploadController from './ProjectUploadController.mjs'
import { RateLimiter } from '../../infrastructure/RateLimiter.mjs'
import RateLimiterMiddleware from '../Security/RateLimiterMiddleware.mjs'
import Settings from '@overleaf/settings'
import AsyncLocalStorage from '../../infrastructure/AsyncLocalStorage.mjs'
import {
  decodeEncodedUpload,
  multerErrorHandler,
} from '../../infrastructure/Multer.mjs'
import {
  createChunkMulterMiddleware,
  decodeEncodedUploadMetadata,
  finalizeChunkedUpload,
  receiveUploadChunk,
} from '../../infrastructure/UploadBypass.mjs'
import { UPLOAD_CHUNK_ENDPOINT } from '../../../../shared/upload-bypass.mjs'
import { getRawReqInput } from '../../infrastructure/Validation.mjs'

const rateLimiters = {
  projectUpload: new RateLimiter('project-upload', {
    points: 20,
    duration: 60,
  }),
  fileUpload: new RateLimiter('file-upload', {
    points: 500,
    duration: 60 * 15,
  }),
  uploadChunk: new RateLimiter('upload-chunk', {
    points: 1000,
    duration: 60 * 15,
  }),
}

export default {
  apply(webRouter) {
    const chunkMulterMiddleware = createChunkMulterMiddleware()

    webRouter.post(
      UPLOAD_CHUNK_ENDPOINT,
      AuthenticationController.requireLogin(),
      RateLimiterMiddleware.rateLimit(rateLimiters.uploadChunk),
      chunkMulterMiddleware,
      decodeEncodedUpload,
      receiveUploadChunk,
      multerErrorHandler
    )

    webRouter.post(
      '/project/new/upload',
      AuthenticationController.requireLogin(),
      RateLimiterMiddleware.rateLimit(rateLimiters.projectUpload),
      ProjectUploadController.multerMiddleware,
      decodeEncodedUpload,
      decodeEncodedUploadMetadata,
      finalizeChunkedUpload,
      ProjectUploadController.uploadProject,
      multerErrorHandler
    )

    if (Settings.enablePandocConversions) {
      webRouter.post(
        '/project/new/import-document',
        AuthenticationController.requireLogin(),
        RateLimiterMiddleware.rateLimit(rateLimiters.projectUpload),
        ProjectUploadController.multerMiddleware,
        decodeEncodedUpload,
        decodeEncodedUploadMetadata,
        finalizeChunkedUpload,
        ProjectUploadController.importDocument,
        multerErrorHandler
      )
      // Keep old route for backwards compatibility with old frontends that haven't reloaded
      webRouter.post(
        '/project/new/import-docx',
        AuthenticationController.requireLogin(),
        RateLimiterMiddleware.rateLimit(rateLimiters.projectUpload),
        ProjectUploadController.multerMiddleware,
        decodeEncodedUpload,
        decodeEncodedUploadMetadata,
        finalizeChunkedUpload,
        (req, res, next) => {
          getRawReqInput(req).query.type = 'docx'
          next()
        },
        ProjectUploadController.importDocument,
        multerErrorHandler
      )
    }

    const fileUploadEndpoint = '/Project/:Project_id/upload'
    const fileUploadRateLimit = RateLimiterMiddleware.rateLimit(
      rateLimiters.fileUpload,
      {
        params: ['Project_id'],
      }
    )
    if (Settings.allowAnonymousReadAndWriteSharing) {
      webRouter.post(
        fileUploadEndpoint,
        fileUploadRateLimit,
        AsyncLocalStorage.middleware,
        AuthorizationMiddleware.ensureUserCanWriteProjectContent,
        ProjectUploadController.multerMiddleware,
        decodeEncodedUpload,
        decodeEncodedUploadMetadata,
        finalizeChunkedUpload,
        ProjectUploadController.uploadFile,
        multerErrorHandler
      )
    } else {
      webRouter.post(
        fileUploadEndpoint,
        fileUploadRateLimit,
        AuthenticationController.requireLogin(),
        AsyncLocalStorage.middleware,
        AuthorizationMiddleware.ensureUserCanWriteProjectContent,
        ProjectUploadController.multerMiddleware,
        decodeEncodedUpload,
        decodeEncodedUploadMetadata,
        finalizeChunkedUpload,
        ProjectUploadController.uploadFile,
        multerErrorHandler
      )
    }
  },
}
