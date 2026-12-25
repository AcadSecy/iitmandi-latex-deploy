import express from 'express'
import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import ProfilePhotoController from './ProfilePhotoController.mjs'

// The browser scales the photo down before it sends it
const MAX_PHOTO_SIZE = '200kb'

const photoRateLimiter = new RateLimiter('profile-photo', {
  points: 20,
  duration: 60,
})

export default {
  apply(webRouter) {
    webRouter.get(
      '/user/photo',
      AuthenticationController.requireLogin(),
      ProfilePhotoController.getPhoto
    )
    webRouter.post(
      '/user/photo',
      AuthenticationController.requireLogin(),
      RateLimiterMiddleware.rateLimit(photoRateLimiter),
      express.raw({ type: 'image/jpeg', limit: MAX_PHOTO_SIZE }),
      ProfilePhotoController.setPhoto
    )
    webRouter.delete(
      '/user/photo',
      AuthenticationController.requireLogin(),
      ProfilePhotoController.deletePhoto
    )
  },
}
