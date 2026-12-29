import logger from '@overleaf/logger'
import { expressify } from '@overleaf/promise-utils'
import AuthorizationMiddleware from '../../../../app/src/Features/Authorization/AuthorizationMiddleware.mjs'
import ChapterCompile from './ChapterCompile.mjs'

let applied = false

// ?rootDocId= is the root the editor compiles, which can be the open file
// rather than the project's main document
async function sendChapters(req, res) {
  const { rootDocId } = req.query
  const chapters = await ChapterCompile.getChapters(
    req.params.Project_id,
    typeof rootDocId === 'string' && rootDocId ? rootDocId : undefined
  )
  res.json({ chapters })
}

export default {
  sendChapters,
  apply(webRouter) {
    // router.mjs applies module routers more than once
    if (applied) return
    applied = true
    logger.debug({}, 'Init chapter compile module')

    webRouter.get(
      '/project/:Project_id/chapters',
      AuthorizationMiddleware.ensureUserCanReadProject,
      expressify(sendChapters)
    )
  },
}
