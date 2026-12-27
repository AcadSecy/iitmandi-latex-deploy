import Settings from '@overleaf/settings'
import ProfilePhoto from './app/src/ProfilePhoto.mjs'
import ProfilePhotoRouter from './app/src/ProfilePhotoRouter.mjs'

/** @import { WebModule } from "../../types/web-module" */

/** @type {WebModule} */
const ProfilePhotoModule = {
  router: Settings.enableProfilePhoto ? ProfilePhotoRouter : undefined,
  hooks: { promises: { deleteUser: ProfilePhoto.remove } },
}

export default ProfilePhotoModule
