// The Institute's ModSecurity proxy returns Apache 403 for any request body
// containing `${...}` or `$(...)` (including JSON `\u0024` escapes). When a
// JSON request body contains those patterns, fetchJSON (in
// frontend/js/infrastructure/fetch-json.ts) sends it base64-encoded inside
// `{ payload }` with `X-Overleaf-Body-Encoding: base64`, and this middleware
// restores the decoded JSON body before method override, CSRF and routing.

import HttpErrorHandler from '../Features/Errors/HttpErrorHandler.mjs'
import { plainTextResponse } from './Response.mjs'
import { getRawReqInput } from './Validation.mjs'
import {
  BODY_ENCODING_BASE64,
  BODY_ENCODING_HEADER,
} from '../../../shared/encoded-json-body.mjs'

const HEADER_NAME = BODY_ENCODING_HEADER.toLowerCase()
const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

function isJsonRequest(req) {
  if (typeof req.is === 'function') {
    return Boolean(req.is('application/json'))
  }
  const contentType = req.headers?.['content-type']
  if (typeof contentType !== 'string') {
    return false
  }
  return (
    contentType.split(';', 1)[0].trim().toLowerCase() === 'application/json'
  )
}

function isPayloadEnvelope(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return false
  }
  const keys = Object.keys(body)
  return (
    keys.length === 1 &&
    keys[0] === 'payload' &&
    typeof body.payload === 'string'
  )
}

function createMalformedBodyError(message, cause) {
  return Object.assign(
    new SyntaxError(message, cause ? { cause } : undefined),
    {
      status: 400,
      statusCode: 400,
    }
  )
}

function decodeBase64Json(payload) {
  if (typeof payload !== 'string' || payload.length === 0) {
    throw createMalformedBodyError('Empty encoded JSON payload')
  }
  const bytes = Buffer.from(payload, 'base64')
  if (bytes.toString('base64') !== payload) {
    throw createMalformedBodyError('Invalid base64 in encoded JSON payload')
  }
  let jsonText
  try {
    jsonText = utf8Decoder.decode(bytes)
  } catch (err) {
    throw createMalformedBodyError('Invalid UTF-8 in encoded JSON payload', err)
  }
  let parsed
  try {
    parsed = JSON.parse(jsonText)
  } catch (err) {
    throw createMalformedBodyError('Invalid JSON in encoded JSON payload', err)
  }
  // Match express.json({ strict: true }) so downstream middlewares (e.g.
  // Csrf.mjs) never receive a top-level primitive as req.body.
  if (typeof parsed !== 'object' || parsed === null) {
    throw createMalformedBodyError(
      'Encoded JSON body must be an object or array'
    )
  }
  return parsed
}

function sendBadRequest(req, res, err) {
  if (req.logger) {
    return HttpErrorHandler.handleErrorByStatusCode(req, res, err, 400)
  }
  res.status(400)
  if (req.accepts?.(['html', 'json']) === 'json') {
    return res.json({})
  }
  return plainTextResponse(res, 'client error')
}

export default function encodedJsonBody(req, res, next) {
  if (req.headers?.[HEADER_NAME] !== BODY_ENCODING_BASE64) {
    return next()
  }
  if (!isJsonRequest(req)) {
    return next()
  }
  const { body } = getRawReqInput(req)
  if (!isPayloadEnvelope(body)) {
    return next()
  }
  try {
    req.body = decodeBase64Json(body.payload)
    next()
  } catch (err) {
    sendBadRequest(req, res, err)
  }
}

export { decodeBase64Json, isJsonRequest, isPayloadEnvelope }
