import logger from '@overleaf/logger'
import MySnippetsRouter from './app/src/MySnippetsRouter.mjs'
import MySnippets from './app/src/MySnippets.mjs'

/** @import { WebModule } from "../../types/web-module" */

/** @type {WebModule} */
const MySnippetsModule = {
  router: MySnippetsRouter,
  hooks: {
    promises: {
      // A deleted account can be restored until it expires; its snippets go
      // then.
      async expireDeletedUser(userId) {
        try {
          await MySnippets.removeAll(userId)
        } catch (err) {
          logger.warn({ userId, err }, 'could not remove deleted user snippets')
        }
      },
    },
  },
}

export default MySnippetsModule
