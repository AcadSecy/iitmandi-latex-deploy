import _ from 'lodash'
import {
  db,
  ObjectId,
  READ_PREFERENCE_SECONDARY,
} from '../../infrastructure/mongodb.mjs'
import Modules from '../../infrastructure/Modules.mjs'
import mongoose from '../../infrastructure/Mongoose.mjs'
import { callbackify } from 'node:util'
import { Project } from '../../models/Project.mjs'
import { DeletedProject } from '../../models/DeletedProject.mjs'
import { ProjectInvite } from '../../models/ProjectInvite.mjs'
import { ProjectAuditLogEntry } from '../../models/ProjectAuditLogEntry.mjs'
import Errors from '../Errors/Errors.js'
import logger from '@overleaf/logger'
import Settings from '@overleaf/settings'
import DocumentUpdaterHandler from '../DocumentUpdater/DocumentUpdaterHandler.mjs'
import TagsHandler from '../Tags/TagsHandler.mjs'
import ProjectDetailsHandler from './ProjectDetailsHandler.mjs'
import CollaboratorsHandler from '../Collaborators/CollaboratorsHandler.mjs'
import CollaboratorsGetter from '../Collaborators/CollaboratorsGetter.mjs'
import CollaboratorsInviteHandler from '../Collaborators/CollaboratorsInviteHandler.mjs'
import DocstoreManager from '../Docstore/DocstoreManager.mjs'
import EditorRealTimeController from '../Editor/EditorRealTimeController.mjs'
import HistoryManager from '../History/HistoryManager.mjs'
import ChatApiHandler from '../Chat/ChatApiHandler.mjs'
import CompileManager from '../Compile/CompileManager.mjs'
import { promiseMapWithLimit } from '@overleaf/promise-utils'
import { DeletedProjectReasons } from './DeletedProjectReasons.mjs'

const PROJECT_EXPIRATION_BATCH_SIZE = 10000

export default {
  markAsDeletedByExternalSource: callbackify(markAsDeletedByExternalSource),
  unmarkAsDeletedByExternalSource: callbackify(unmarkAsDeletedByExternalSource),
  deleteUsersProjects: callbackify(deleteUsersProjects),
  expireDeletedProjectsAfterDuration: callbackify(
    expireDeletedProjectsAfterDuration
  ),
  restoreProject: callbackify(restoreProject),
  archiveProject: callbackify(archiveProject),
  unarchiveProject: callbackify(unarchiveProject),
  trashProject: callbackify(trashProject),
  untrashProject: callbackify(untrashProject),
  deleteProject: callbackify(deleteProject),
  undeleteProject: callbackify(undeleteProject),
  expireDeletedProject: callbackify(expireDeletedProject),
  promises: {
    archiveProject,
    unarchiveProject,
    trashProject,
    untrashProject,
    deleteProject,
    undeleteProject,
    expireDeletedProject,
    markAsDeletedByExternalSource,
    unmarkAsDeletedByExternalSource,
    deleteUsersProjects,
    expireDeletedProjectsAfterDuration,
    restoreProject,
  },
}

async function markAsDeletedByExternalSource(projectId) {
  logger.debug(
    { projectId },
    'marking project as deleted by external data source'
  )
  await Project.updateOne(
    { _id: projectId },
    { deletedByExternalDataSource: true }
  ).exec()
  EditorRealTimeController.emitToRoom(
    projectId,
    'projectRenamedOrDeletedByExternalSource'
  )
}

async function unmarkAsDeletedByExternalSource(projectId) {
  await Project.updateOne(
    { _id: projectId },
    { deletedByExternalDataSource: false }
  ).exec()
}

async function deleteUsersProjects(userId, options = {}) {
  const projects = await Project.find({ owner_ref: userId }, { _id: 1 }).exec()
  logger.info(
    { userId, projectCount: projects.length },
    'found user projects to delete'
  )
  await promiseMapWithLimit(5, projects, project =>
    deleteProject(project._id, {
      ...options,
      deletedReason: DeletedProjectReasons.ACCOUNT_DELETION,
    })
  )
  logger.info({ userId }, 'deleted all user projects')
  await CollaboratorsHandler.promises.removeUserFromAllProjects(userId)
}

async function expireDeletedProjectsAfterDuration() {
  const deletedProjects = await DeletedProject.find(
    {
      'deleterData.deletedAt': {
        $lt: new Date(Date.now() - Settings.projectHardDeletionDelay),
      },
      project: { $type: 'object' },
    },
    { 'deleterData.deletedProjectId': 1 }
  )
    .limit(PROJECT_EXPIRATION_BATCH_SIZE)
    .read(READ_PREFERENCE_SECONDARY)
  const projectIds = _.shuffle(
    deletedProjects.map(
      deletedProject => deletedProject.deleterData.deletedProjectId
    )
  )
  logger.info(
    {
      projectCount: projectIds.length,
      retentionPeriodInDays:
        Settings.projectHardDeletionDelay / (1000 * 60 * 60 * 24),
    },
    'expiring batch of deleted projects'
  )
  let processedCount = 0
  let failedCount = 0
  let firstError
  for (const projectId of projectIds) {
    try {
      await expireDeletedProject(projectId)
      processedCount++
    } catch (error) {
      failedCount++
      firstError ??= error
      logger.warn(
        { error, projectId },
        'something went wrong expiring deleted project in batch'
      )
    }
    if (Settings.shuttingDown) {
      logger.warn(
        { projectCount: projectIds.length, processedCount },
        'graceful shutdown in progress, stopping batch of deleted projects early'
      )
      return
    }
  }
  if (failedCount > 0) {
    logger.warn(
      { projectCount: projectIds.length, processedCount, failedCount },
      'some deleted projects failed to expire in batch'
    )
    throw firstError
  }
  logger.info(
    { projectCount: projectIds.length },
    'batch of deleted projects expired successfully'
  )
}

async function restoreProject(projectId) {
  await Project.updateOne(
    { _id: projectId },
    { $unset: { archived: true } }
  ).exec()
}

async function archiveProject(projectId, userId) {
  await Project.updateOne(
    { _id: projectId },
    {
      $addToSet: { archived: new ObjectId(userId) },
      $pull: { trashed: new ObjectId(userId) },
    }
  )
}

async function unarchiveProject(projectId, userId) {
  await Project.updateOne(
    { _id: projectId },
    { $pull: { archived: new ObjectId(userId) } }
  )
}

async function trashProject(projectId, userId) {
  await Project.updateOne(
    { _id: projectId },
    {
      $addToSet: { trashed: new ObjectId(userId) },
      $pull: { archived: new ObjectId(userId) },
    }
  )
}

async function untrashProject(projectId, userId) {
  await Project.updateOne(
    { _id: projectId },
    { $pull: { trashed: new ObjectId(userId) } }
  )
}

async function deleteProject(projectId, options = {}) {
  let blocked = false
  try {
    const project = await Project.findOne(
      { _id: projectId },
      { owner_ref: 1 }
    ).exec()
    if (!project) {
      throw new Errors.NotFoundError('project not found')
    }

    // Disconnect everybody who has the project open. By the time their editors
    // are back, the project is gone and they say so.
    EditorRealTimeController.emitToRoom(projectId, 'project:deleted')

    blocked = true
    try {
      // flushProjectToMongoAndDelete performs flush to mongo and history.
      // From here on, edits that are still under way are turned down.
      await DocumentUpdaterHandler.promises.flushProjectToMongoAndDelete(
        projectId,
        { block: true }
      )
    } catch (err) {
      // Try harder at flushing the project.
      // Step 1: Flush to mongo, do not delete yet
      await DocumentUpdaterHandler.promises.flushProjectToMongo(projectId)
      try {
        // Step 2: Attempt to flush the history, this will likely fail.
        await HistoryManager.promises.flushProject(projectId)
      } catch {
        // We found a project with a broken history.
        // Step 3: Resync the history
        await HistoryManager.promises.resyncProject(projectId, {
          force: true,
        })
      }
      // Step 4: Try again, this time delete the docs
      await DocumentUpdaterHandler.promises.flushProjectToMongoAndDelete(
        projectId,
        { block: true }
      )
    }

    const memberIds = await CollaboratorsGetter.promises.getMemberIds(projectId)

    const deleterData = await mongoose.connection.transaction(async session => {
      const project = await Project.findOneAndDelete(
        { _id: projectId },
        { session }
      ).exec()
      if (project) return await saveDeletedProject(project, options, session)
    })
    blocked = false
    if (!deleterData) {
      throw new Errors.NotFoundError('project not found')
    }
    CompileManager.stopProjectCompiles(projectId)

    // and those who were back before that
    EditorRealTimeController.emitToRoom(projectId, 'project:deleted')

    try {
      await DocstoreManager.promises.archiveProject(projectId)
    } catch (err) {
      // The docs will still be deleted when the soft-deleted project expires.
      logger.warn(
        { projectId, err },
        'failed archiving doc via docstore as part of project soft-deletion'
      )
    }

    for (const memberId of memberIds) {
      TagsHandler.promises
        .removeProjectFromAllTags(memberId, projectId)
        .catch(err => {
          logger.err(
            { err, memberId, projectId },
            'failed to remove project from tags'
          )
        })
    }

    CollaboratorsInviteHandler.promises
      .cancelInviteNotifications(projectId)
      .catch(err => {
        logger.err({ err, projectId }, 'failed to cancel invite notifications')
      })

    logger.info(
      { projectId, userId: project.owner_ref },
      'successfully deleted project'
    )
    return {
      deletedAt: deleterData.deletedAt,
      deleterId: deleterData.deleterId,
    }
  } catch (err) {
    logger.warn({ err }, 'problem deleting project')
    if (blocked) {
      // The project is still there and can be edited on
      try {
        await DocumentUpdaterHandler.promises.unblockProject(projectId)
      } catch (unblockErr) {
        logger.warn({ err: unblockErr, projectId }, 'failed to unblock project')
      }
    }
    throw err
  }
}

async function saveDeletedProject(project, options, session) {
  const deleterData = {
    deletedAt: new Date(),
    deleterId:
      options.deleterUser != null ? options.deleterUser._id : undefined,
    deleterIpAddress: options.ipAddress,
    deletedReason: options.deletedReason,
    deletedProjectId: project._id,
    deletedProjectOwnerId: project.owner_ref,
    deletedProjectCollaboratorIds: project.collaberator_refs,
    deletedProjectReadOnlyIds: project.readOnly_refs,
    deletedProjectReviewerIds: project.reviewer_refs,
    deletedProjectReadWriteTokenAccessIds: project.tokenAccessReadAndWrite_refs,
    deletedProjectOverleafId: project.overleaf
      ? project.overleaf.id
      : undefined,
    deletedProjectOverleafHistoryId:
      project.overleaf && project.overleaf.history
        ? project.overleaf.history.id
        : undefined,
    deletedProjectReadOnlyTokenAccessIds: project.tokenAccessReadOnly_refs,
    deletedProjectReadWriteToken: project.tokens.readAndWrite,
    deletedProjectReadOnlyToken: project.tokens.readOnly,
    deletedProjectLastUpdatedAt: project.lastUpdated,
  }

  Object.keys(deleterData).forEach(key =>
    deleterData[key] === undefined ? delete deleterData[key] : ''
  )

  await DeletedProject.updateOne(
    { 'deleterData.deletedProjectId': project._id },
    { project, deleterData },
    { upsert: true, session }
  )

  return deleterData
}

async function undeleteProject(projectId, options = {}) {
  projectId = new ObjectId(projectId)
  const deletedProject = await DeletedProject.findOne({
    'deleterData.deletedProjectId': projectId,
  }).exec()

  if (!deletedProject) {
    throw new Errors.NotFoundError('project_not_found')
  }

  if (!deletedProject.project) {
    throw new Errors.NotFoundError('project_too_old_to_restore')
  }

  const restored = new Project(deletedProject.project)

  if (options.userId) {
    restored.owner_ref = options.userId
  }

  // if we're undeleting, we want the document to show up
  restored.name = await ProjectDetailsHandler.promises.generateUniqueName(
    deletedProject.deleterData.deletedProjectOwnerId,
    restored.name + (options.suffix ?? ' (Restored)')
  )
  restored.archived = undefined

  if (restored.deletedDocs && restored.deletedDocs.length > 0) {
    await promiseMapWithLimit(10, restored.deletedDocs, async deletedDoc => {
      // back fill context of deleted docs
      const { _id: docId, name, deletedAt } = deletedDoc
      await DocstoreManager.promises.deleteDoc(
        projectId,
        docId,
        name,
        deletedAt
      )
    })
    restored.deletedDocs = []
  }

  // we can't use Mongoose to re-insert the project, as it won't
  // create a new document with an _id already specified. We need to
  // insert it directly into the collection

  await db.projects.insertOne(restored)
  // deleteProject() blocked it, in case it was deleted a moment ago
  try {
    await DocumentUpdaterHandler.promises.unblockProject(projectId)
  } catch (err) {
    logger.warn({ err, projectId }, 'failed to unblock project')
  }
  await DeletedProject.deleteOne({ _id: deletedProject._id }).exec()
  return restored
}

async function expireDeletedProject(projectId) {
  try {
    logger.info({ projectId }, 'expiring deleted project')
    const activeProject = await Project.findById(projectId, { _id: 1 }).exec()
    if (activeProject) {
      // That project is active. The deleted project record might be there
      // because of an incomplete delete or undelete operation. Clean it up and
      // return.
      logger.info(
        { projectId },
        'deleted project record found but project is active'
      )
      await DeletedProject.deleteOne({
        'deleterData.deletedProjectId': projectId,
      })
      return
    }

    const deletedProject = await DeletedProject.findOne({
      'deleterData.deletedProjectId': projectId,
    }).exec()
    if (!deletedProject) {
      throw new Errors.NotFoundError(
        `No deleted project found for project id ${projectId}`
      )
    }
    if (!deletedProject.project) {
      logger.warn(
        { projectId },
        `Attempted to expire already-expired deletedProject`
      )
      return
    }
    const userId = deletedProject.deleterData?.deletedProjectOwnerId?.toString()
    const historyId =
      deletedProject.project.overleaf &&
      deletedProject.project.overleaf.history &&
      deletedProject.project.overleaf.history.id

    logger.info({ projectId, userId }, 'destroying expired project data')

    await Promise.all([
      DocstoreManager.promises.destroyProject(deletedProject.project._id),
      HistoryManager.promises.deleteProject(
        deletedProject.project._id,
        historyId
      ),
      ChatApiHandler.promises.destroyProject(deletedProject.project._id),
      ProjectAuditLogEntry.deleteMany({ projectId }),
      ProjectInvite.deleteMany({
        projectId: deletedProject.project._id,
      }).exec(),
      Modules.promises.hooks.fire('projectExpired', deletedProject.project._id),
    ])

    logger.info(
      { projectId, userId },
      'redacting PII from the deleted project record'
    )
    await DeletedProject.updateOne(
      {
        _id: deletedProject._id,
      },
      {
        $set: {
          'deleterData.deleterIpAddress': null,
          project: null,
        },
      }
    ).exec()
    logger.info({ projectId, userId }, 'expired deleted project successfully')
  } catch (error) {
    logger.warn({ projectId, error }, 'error expiring deleted project')
    throw error
  }
}
