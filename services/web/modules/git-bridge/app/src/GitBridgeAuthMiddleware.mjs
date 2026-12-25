import logger from '@overleaf/logger'
import AuthorizationManager from '../../../../app/src/Features/Authorization/AuthorizationManager.mjs'
import Errors from '../../../../app/src/Features/Errors/Errors.js'
import GitBridgePATManager from './GitBridgePATManager.mjs'

const permissionChecks = {
  read: AuthorizationManager.promises.canUserReadProject,
  write: AuthorizationManager.promises.canUserWriteProjectContent
}

// A project that doesn't exist is one that nobody may read
async function isAllowed(permission, userId, projectId) {
  try {
    return await permissionChecks[permission](userId, projectId, null)
  } catch (err) {
    if (err instanceof Errors.NotFoundError) return false
    throw err
  }
}

export default function ensureTokenProjectAccess(permission) {
  if (!permissionChecks[permission]) {
    throw new Error(`Invalid permission: ${permission}`)
  }

  return async function (req, res, next) {
    try {
      const projectId = req.params.project_id
      if (!projectId) return res.sendStatus(400)

      const header = req.headers.authorization || ''
      const [scheme, token] = header.trim().split(/\s+/, 2)
      if (scheme?.toLowerCase() !== 'bearer' || !token) {
        return res.sendStatus(401)
      }

      const userId = await GitBridgePATManager.getUserId(token)
      if (!userId) return res.sendStatus(401)

      if (!(await isAllowed(permission, userId, projectId))) {
        // The same answer whether the project doesn't exist or isn't theirs,
        // and another one only for a person who can see it but not change it
        const canRead =
          permission !== 'read' && (await isAllowed('read', userId, projectId))
        return res.sendStatus(canRead ? 403 : 404)
      }

      req.user_id = userId
      return next()
    } catch (err) {
      logger.error({ err }, 'Failed to check personal access token')
      return res.sendStatus(500)
    }
  }
}
