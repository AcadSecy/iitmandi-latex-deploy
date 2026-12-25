import Modules from '../../app/src/infrastructure/Modules.mjs'
import ProfilePhoto from './app/src/ProfilePhoto.mjs'
import ProfilePhotoRouter from './app/src/ProfilePhotoRouter.mjs'

/** @import { WebModule } from "../../types/web-module" */

Modules.hooks.attach('deleteUser', ProfilePhoto.remove)

/** @type {WebModule} */
const ProfilePhotoModule = {
  router: ProfilePhotoRouter,
}

export default ProfilePhotoModule
