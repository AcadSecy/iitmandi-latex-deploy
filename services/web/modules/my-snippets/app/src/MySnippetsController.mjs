import { expressify } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import Validation, {
  InvalidRequestError,
} from '../../../../app/src/infrastructure/Validation.mjs'
import MySnippets, { SnippetError, validateSnippet } from './MySnippets.mjs'

// InvalidRequestError is only a named export: taking it from the default
// export gave undefined, so a bad encoded body threw a TypeError (a 500)
// instead of the validation error (a 400).
const { z, zz, parseReq } = Validation

const snippetBody = z.object({ name: z.string(), body: z.string() })
// The browser sends the fields base64-encoded in `payload`: the Institute's
// ModSecurity proxy refuses any request body containing `${...}` (the tab
// stops in a snippet) or `$(...)` with Apache's 403 page.
const encodedSnippetBody = z.object({ payload: z.string() })
const requestBody = z.union([snippetBody, encodedSnippetBody])
const createSchema = z.object({ body: requestBody })
const updateSchema = z.object({
  params: z.object({ snippetId: zz.objectId() }),
  body: requestBody,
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

function decodeSnippetBody(body) {
  if (!('payload' in body)) return body
  let decoded
  try {
    decoded = JSON.parse(Buffer.from(body.payload, 'base64').toString('utf8'))
  } catch {
    decoded = null
  }
  const parsed = snippetBody.safeParse(decoded)
  if (!parsed.success) throw new InvalidRequestError(parsed.error)
  return parsed.data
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
    const snippet = await MySnippets.create(
      userOf(req),
      validateSnippet(decodeSnippetBody(body))
    )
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
      validateSnippet(decodeSnippetBody(body))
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
