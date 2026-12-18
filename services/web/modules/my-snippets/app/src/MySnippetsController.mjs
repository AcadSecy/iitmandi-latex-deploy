import { expressify } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import Validation from '../../../../app/src/infrastructure/Validation.mjs'
import MySnippets, { SnippetError, validateSnippet } from './MySnippets.mjs'

const { z, zz, parseReq } = Validation

const snippetBody = z.object({ name: z.string(), body: z.string() })
const createSchema = z.object({ body: snippetBody })
const updateSchema = z.object({
  params: z.object({ snippetId: zz.objectId() }),
  body: snippetBody,
})
const removeSchema = z.object({
  params: z.object({ snippetId: zz.objectId() }),
})

// Every route works on the snippets of the user who is logged in, and only
// on theirs: nothing in a request names another user.
const userOf = req => SessionManager.getLoggedInUserId(req.session)

function refuse(res, error) {
  if (!(error instanceof SnippetError)) throw error
  res.status(error.code === 'not_found' ? 404 : 422).json({ error: error.code })
}

async function listSnippets(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  res.json({
    snippets: await MySnippets.list(userOf(req)),
    limits: MySnippets.limits(),
  })
}

async function createSnippet(req, res) {
  const { body } = parseReq(req, createSchema)
  try {
    const snippet = await MySnippets.create(userOf(req), validateSnippet(body))
    res.json({ snippet })
  } catch (error) {
    refuse(res, error)
  }
}

async function updateSnippet(req, res) {
  const { params, body } = parseReq(req, updateSchema)
  try {
    const snippet = await MySnippets.update(
      userOf(req),
      params.snippetId,
      validateSnippet(body)
    )
    res.json({ snippet })
  } catch (error) {
    refuse(res, error)
  }
}

async function deleteSnippet(req, res) {
  const { params } = parseReq(req, removeSchema)
  try {
    await MySnippets.remove(userOf(req), params.snippetId)
    res.sendStatus(204)
  } catch (error) {
    refuse(res, error)
  }
}

export default {
  listSnippets: expressify(listSnippets),
  createSnippet: expressify(createSnippet),
  updateSnippet: expressify(updateSnippet),
  deleteSnippet: expressify(deleteSnippet),
}
