import { Tag } from '../../models/Tag.mjs'
import Errors from '../Errors/Errors.js'
import { callbackify } from '@overleaf/promise-utils'
import Errors from '../Errors/Errors.js'

const MAX_TAG_LENGTH = 50

function normalizeTagName(name) {
  return typeof name === 'string' ? name.trim().toLowerCase() : ''
}

async function findTagByNormalizedName(userId, name, excludeTagId) {
  const normalized = normalizeTagName(name)
  if (!normalized) {
    return null
  }
  const tags = await Tag.find({ user_id: userId })
  return (
    tags.find(
      tag =>
        String(tag._id) !== String(excludeTagId) &&
        normalizeTagName(tag.name) === normalized
    ) || null
  )
}

async function getAllTags(userId) {
  return Tag.find({ user_id: userId })
}

async function countTagsForProject(userId, projectId) {
  return Tag.countDocuments({ user_id: userId, project_ids: projectId })
}

async function getTagsForProject(userId, projectId) {
  return Tag.find({ user_id: userId, project_ids: projectId }, '-project_ids')
}

<<<<<<< HEAD
async function createTag(userId, name, color, options = {}) {
  if (options.rejectDuplicates) {
    name = name.trim()
    if (!name) {
      throw new Error('Empty tag name')
    }
  }
  if (name.length > MAX_TAG_LENGTH) {
    if (options.truncate) {
      name = name.slice(0, MAX_TAG_LENGTH)
    } else {
      throw new Error('Exceeded max tag length')
    }
  }
  if (options.rejectDuplicates) {
    const existing = await findTagByNormalizedName(userId, name)
    if (existing) {
      throw new Errors.DuplicateNameError('Tag already exists', {
        existingName: existing.name,
      })
    }
  }
=======
function checkName(name) {
  name = name.trim()
  if (name.length === 0) {
    throw new Errors.InvalidError('Tag name is empty')
  }
  if (name.length > MAX_TAG_LENGTH) {
    throw new Errors.InvalidError('Exceeded max tag length')
  }
  return name
}

// A user has only one tag of each name
async function updateNamedTag(userId, tagId, fields) {
  try {
    return await Tag.updateOne(
      { _id: tagId, user_id: userId },
      { $set: fields }
    )
  } catch (error) {
    if (error && error.code === 11000) {
      throw new Errors.DuplicateNameError('Tag name is already used')
    }
    throw error
  }
}

async function createTag(userId, name, color, options = {}) {
  name = checkName(options.truncate ? name.slice(0, MAX_TAG_LENGTH) : name)
>>>>>>> public/f/lists-tags-and-invites
  try {
    return await Tag.create({ user_id: userId, name, color })
  } catch (error) {
    // on duplicate key error return existing tag unless caller rejects duplicates
    if (error && error.code === 11000) {
      const existing = await Tag.findOne({ user_id: userId, name })
      if (options.rejectDuplicates) {
        throw new Errors.DuplicateNameError('Tag already exists', {
          existingName: existing?.name ?? name,
        })
      }
      return existing
    }
    throw error
  }
}

<<<<<<< HEAD
async function renameTag(userId, tagId, name, options = {}) {
  if (options.rejectDuplicates) {
    name = name.trim()
    if (!name) {
      throw new Error('Empty tag name')
    }
  }
  if (name.length > MAX_TAG_LENGTH) {
    throw new Error('Exceeded max tag length')
  }
  if (options.rejectDuplicates) {
    const existing = await findTagByNormalizedName(userId, name, tagId)
    if (existing) {
      throw new Errors.DuplicateNameError('Tag already exists', {
        existingName: existing.name,
      })
    }
  }
  try {
    return await Tag.updateOne(
      {
        _id: tagId,
        user_id: userId,
      },
      {
        $set: {
          name,
        },
      }
    )
  } catch (error) {
    if (options.rejectDuplicates && error && error.code === 11000) {
      const existing = await Tag.findOne({ user_id: userId, name })
      throw new Errors.DuplicateNameError('Tag already exists', {
        existingName: existing?.name ?? name,
      })
    }
    throw error
  }
}

async function editTag(userId, tagId, name, color, options = {}) {
  if (options.rejectDuplicates) {
    name = name.trim()
    if (!name) {
      throw new Error('Empty tag name')
    }
  }
  if (name.length > MAX_TAG_LENGTH) {
    throw new Error('Exceeded max tag length')
  }
  if (options.rejectDuplicates) {
    const existing = await findTagByNormalizedName(userId, name, tagId)
    if (existing) {
      throw new Errors.DuplicateNameError('Tag already exists', {
        existingName: existing.name,
      })
    }
  }
  try {
    return await Tag.updateOne(
      {
        _id: tagId,
        user_id: userId,
      },
      {
        $set: {
          name,
          color,
        },
      }
    )
  } catch (error) {
    if (options.rejectDuplicates && error && error.code === 11000) {
      const existing = await Tag.findOne({ user_id: userId, name })
      throw new Errors.DuplicateNameError('Tag already exists', {
        existingName: existing?.name ?? name,
      })
    }
    throw error
  }
=======
async function renameTag(userId, tagId, name) {
  return updateNamedTag(userId, tagId, { name: checkName(name) })
}

async function editTag(userId, tagId, name, color) {
  return updateNamedTag(userId, tagId, { name: checkName(name), color })
>>>>>>> public/f/lists-tags-and-invites
}

async function deleteTag(userId, tagId) {
  await Tag.deleteOne({
    _id: tagId,
    user_id: userId,
  })
}

async function removeProjectFromTag(userId, tagId, projectId) {
  const searchOps = {
    _id: tagId,
    user_id: userId,
  }
  const deleteOperation = { $pull: { project_ids: projectId } }
  await Tag.updateOne(searchOps, deleteOperation)
}

async function removeProjectsFromTag(userId, tagId, projectIds) {
  const searchOps = {
    _id: tagId,
    user_id: userId,
  }
  const deleteOperation = { $pullAll: { project_ids: projectIds } }
  await Tag.updateOne(searchOps, deleteOperation)
}

async function addProjectToTag(userId, tagId, projectId) {
  const searchOps = {
    _id: tagId,
    user_id: userId,
  }
  const insertOperation = { $addToSet: { project_ids: projectId } }
  return Tag.findOneAndUpdate(searchOps, insertOperation)
}

async function addProjectsToTag(userId, tagId, projectIds) {
  const searchOps = {
    _id: tagId,
    user_id: userId,
  }
  const insertOperation = { $addToSet: { project_ids: { $each: projectIds } } }
  await Tag.findOneAndUpdate(searchOps, insertOperation)
}

async function addProjectToTagName(userId, name, projectId) {
  const searchOps = {
    name,
    user_id: userId,
  }
  const insertOperation = { $addToSet: { project_ids: projectId } }
  await Tag.updateOne(searchOps, insertOperation, { upsert: true })
}

async function removeProjectFromAllTags(userId, projectId) {
  const searchOps = { user_id: userId }
  const deleteOperation = { $pull: { project_ids: projectId } }
  await Tag.updateMany(searchOps, deleteOperation)
}

async function addProjectToTags(userId, tagIds, projectId) {
  const searchOps = { user_id: userId, _id: { $in: tagIds } }
  const insertOperation = { $addToSet: { project_ids: projectId } }
  await Tag.updateMany(searchOps, insertOperation)
}

export default {
  getAllTags: callbackify(getAllTags),
  countTagsForProject: callbackify(countTagsForProject),
  getTagsForProject: callbackify(getTagsForProject),
  createTag: callbackify(createTag),
  renameTag: callbackify(renameTag),
  editTag: callbackify(editTag),
  deleteTag: callbackify(deleteTag),
  addProjectToTag: callbackify(addProjectToTag),
  addProjectsToTag: callbackify(addProjectsToTag),
  addProjectToTags: callbackify(addProjectToTags),
  removeProjectFromTag: callbackify(removeProjectFromTag),
  removeProjectsFromTag: callbackify(removeProjectsFromTag),
  addProjectToTagName: callbackify(addProjectToTagName),
  removeProjectFromAllTags: callbackify(removeProjectFromAllTags),
  promises: {
    getAllTags,
    countTagsForProject,
    getTagsForProject,
    createTag,
    renameTag,
    editTag,
    deleteTag,
    addProjectToTag,
    addProjectsToTag,
    addProjectToTags,
    removeProjectFromTag,
    removeProjectsFromTag,
    addProjectToTagName,
    removeProjectFromAllTags,
  },
}
