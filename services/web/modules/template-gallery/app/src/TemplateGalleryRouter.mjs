import logger from '@overleaf/logger'

import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import AuthorizationMiddleware from '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import TemplateGalleryController from './TemplateGalleryController.mjs'
import TemplateAuthorizationMiddleware from './TemplateAuthorizationMiddleware.mjs'

const rateLimiterNewTemplate = new RateLimiter('create-template-from-project', {
  points: 20,
  duration: 60,
})
const rateLimiter = new RateLimiter('template-gallery', {
  points: 60,
  duration: 60,
})
const rateLimiterThumbnails = new RateLimiter('template-gallery-thumbnails', {
  points: 240,
  duration: 60,
})
const rateLimiterSharedAddress = new RateLimiter(
  'template-gallery-shared-address',
  { points: 600, duration: 60 }
)
const rateLimiterThumbnailsSharedAddress = new RateLimiter(
  'template-gallery-thumbnails-shared-address',
  { points: 2400, duration: 60 }
)

function galleryRateLimit(limiter, sharedLimiter) {
  const perUserOrIp = RateLimiterMiddleware.rateLimit(limiter)
  const shared = RateLimiterMiddleware.rateLimit(sharedLimiter, {
    ipOnly: true,
  })
  return (req, res, next) =>
    RateLimiterMiddleware.everyoneSharesOneAddress() &&
    !SessionManager.isUserLoggedIn(req.session)
      ? shared(req, res, next)
      : perUserOrIp(req, res, next)
}

export default {
  rateLimiter,
  apply(webRouter) {
    logger.debug({}, 'Init templates router')
    const limit = galleryRateLimit(rateLimiter, rateLimiterSharedAddress)
    const limitThumbnails = galleryRateLimit(
      rateLimiterThumbnails,
      rateLimiterThumbnailsSharedAddress
    )

    webRouter.post(
      '/template/new/:Project_id',
      AuthenticationController.requireLogin(),
      RateLimiterMiddleware.rateLimit(rateLimiterNewTemplate),
      TemplateAuthorizationMiddleware.ensureTemplateManagementAccess,
      AuthorizationMiddleware.ensureUserCanReadProject,
      TemplateGalleryController.createTemplateFromProject
    )

    webRouter.get(
      '/template/:template_id',
      limit,
      TemplateGalleryController.templateDetailsPage
    )

    webRouter.post(
      '/template/:template_id/edit',
      AuthenticationController.requireLogin(),
      limit,
      TemplateAuthorizationMiddleware.ensureTemplateManagementAccess,
      TemplateGalleryController.editTemplate
    )

    webRouter.delete(
      '/template/:template_id/delete',
      AuthenticationController.requireLogin(),
      limit,
      TemplateAuthorizationMiddleware.ensureTemplateManagementAccess,
      TemplateGalleryController.deleteTemplate
    )

    webRouter.get(
      '/templates/:category?',
      limit,
      TemplateGalleryController.templatesCategoryPage
    )

    webRouter.get(
      '/api/template',
      limit,
      TemplateGalleryController.getTemplateJSON
    )

    webRouter.get(
      '/api/templates',
      limit,
      TemplateGalleryController.getCategoryTemplatesJSON
    )

    webRouter.get(
      '/template/:template_id/preview',
      (req, res, next) => {
        const isImage =
          req.query.style === 'thumbnail' || req.query.style === 'preview'
        return isImage ? limitThumbnails(req, res, next) : limit(req, res, next)
      },
      TemplateGalleryController.getTemplatePreview
    )
  },
}
