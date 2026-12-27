import AuthenticationController from '../../../../app/src/Features/Authentication/AuthenticationController.mjs'
import RateLimiterMiddleware from '../../../../app/src/Features/Security/RateLimiterMiddleware.mjs'
import { RateLimiter } from '../../../../app/src/infrastructure/RateLimiter.mjs'
import ProfilePhotoController from './ProfilePhotoController.mjs'

const photoRateLimiter = new RateLimiter('profile-photo', {
  points: 20,
  duration: 60,
})

// initialize() in router.mjs applies module routers three times.
const routers = new WeakSet()

export default {
  apply(webRouter) {
    if (routers.has(webRouter)) return
    routers.add(webRouter)
    const login = AuthenticationController.requireLogin()
    const rateLimit = RateLimiterMiddleware.rateLimit(photoRateLimiter)
    webRouter
      .route('/user/photo')
      .get(login, ProfilePhotoController.getPhoto)
      .post(login, rateLimit, ProfilePhotoController.setPhoto)
      .delete(login, rateLimit, ProfilePhotoController.deletePhoto)
  },
}
