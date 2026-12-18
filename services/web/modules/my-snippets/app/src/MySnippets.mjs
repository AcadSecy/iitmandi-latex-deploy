import {
  ObjectId,
  getCollectionInternal,
} from '../../../../app/src/infrastructure/mongodb.mjs'

// What one user may keep
export const MAX_SNIPPETS = 100
export const MAX_NAME_LENGTH = 60
export const MAX_BODY_LENGTH = 10000

// A name that starts with a backslash is offered as a command, so it must be
// one: a backslash and letters only
const COMMAND_NAME = /^\\[A-Za-z]+$/
// eslint-disable-next-line no-control-regex
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

export class SnippetError extends Error {
  constructor(code) {
    super(code)
    this.code = code
  }
}

/**
 * The name and body to store, or a SnippetError with the code of the
 * first problem.
 */
export function validateSnippet({ name, body }) {
  name = name.trim()
  if (!name) throw new SnippetError('name_required')
  if (name.length > MAX_NAME_LENGTH) throw new SnippetError('name_too_long')
  if (CONTROL_CHARACTERS.test(name)) throw new SnippetError('name_invalid')
  if (name.startsWith('\\') && !COMMAND_NAME.test(name)) {
    throw new SnippetError('command_name_invalid')
  }
  if (!body.trim()) throw new SnippetError('body_required')
  if (body.length > MAX_BODY_LENGTH) throw new SnippetError('body_too_long')
  return { name, body }
}

// One document per user, with the user's id as its own: a user only ever
// reaches the document with their own id, and the limits are checked in the
// same update that adds a snippet.
async function getSnippets() {
  return await getCollectionInternal('userSnippets')
}

const toJSON = ({ id, name, body }) => ({ id: id.toString(), name, body })

async function list(userId) {
  const snippets = await getSnippets()
  const doc = await snippets.findOne(
    { _id: new ObjectId(userId) },
    { projection: { snippets: 1 } }
  )
  return (doc?.snippets ?? []).map(toJSON)
}

async function create(userId, { name, body }) {
  const snippets = await getSnippets()
  const _id = new ObjectId(userId)
  const snippet = { id: new ObjectId(), name, body, updatedAt: new Date() }
  // the document exists before the update below looks at its snippets
  await snippets.updateOne(
    { _id },
    { $setOnInsert: { snippets: [] } },
    { upsert: true }
  )
  const { matchedCount } = await snippets.updateOne(
    {
      _id,
      [`snippets.${MAX_SNIPPETS - 1}`]: { $exists: false },
      'snippets.name': { $ne: name },
    },
    { $push: { snippets: snippet } }
  )
  if (matchedCount === 0) {
    const existing = await list(userId)
    throw new SnippetError(
      existing.length >= MAX_SNIPPETS ? 'too_many_snippets' : 'name_taken'
    )
  }
  return toJSON(snippet)
}

async function update(userId, snippetId, { name, body }) {
  const snippets = await getSnippets()
  const _id = new ObjectId(userId)
  const id = new ObjectId(snippetId)
  const { matchedCount } = await snippets.updateOne(
    {
      _id,
      $and: [
        { snippets: { $elemMatch: { id } } },
        // no other snippet of the user's has the new name
        { snippets: { $not: { $elemMatch: { name, id: { $ne: id } } } } },
      ],
    },
    {
      $set: {
        'snippets.$[snippet].name': name,
        'snippets.$[snippet].body': body,
        'snippets.$[snippet].updatedAt': new Date(),
      },
    },
    { arrayFilters: [{ 'snippet.id': id }] }
  )
  if (matchedCount === 0) {
    const existing = await list(userId)
    throw new SnippetError(
      existing.some(snippet => snippet.id === id.toString())
        ? 'name_taken'
        : 'not_found'
    )
  }
  return { id: id.toString(), name, body }
}

async function remove(userId, snippetId) {
  const snippets = await getSnippets()
  const { modifiedCount } = await snippets.updateOne(
    { _id: new ObjectId(userId) },
    { $pull: { snippets: { id: new ObjectId(snippetId) } } }
  )
  if (modifiedCount === 0) throw new SnippetError('not_found')
}

async function removeAll(userId) {
  const snippets = await getSnippets()
  await snippets.deleteOne({ _id: new ObjectId(userId) })
}

export default {
  list,
  create,
  update,
  remove,
  removeAll,
  limits: () => ({
    maxSnippets: MAX_SNIPPETS,
    maxNameLength: MAX_NAME_LENGTH,
    maxBodyLength: MAX_BODY_LENGTH,
  }),
}
