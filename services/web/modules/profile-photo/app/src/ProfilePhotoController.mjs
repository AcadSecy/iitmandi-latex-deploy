import { expressify } from '@overleaf/promise-utils'
import { UPLOAD_ENCODING_BASE64 } from '../../../../shared/upload-bypass.mjs'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import { parseReq, z } from '../../../../app/src/infrastructure/Validation.mjs'
import ProfilePhoto from './ProfilePhoto.mjs'

const MAX_PHOTO_BYTES = 200 * 1024
const MAX_BASE64_LENGTH = Math.ceil(MAX_PHOTO_BYTES / 3) * 4
const photoSchema = z.object({ body: z.strictObject({ photo: z.string() }) })

const JPEG_START = Buffer.from([0xff, 0xd8, 0xff])

async function getPhoto(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  const jpeg = await ProfilePhoto.get(userId)
  res.setHeader('Cache-Control', 'private, no-store')
  if (!jpeg) return res.sendStatus(204)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.type('image/jpeg').send(jpeg)
}

async function setPhoto(req, res) {
  if (!req.is('application/json')) return res.sendStatus(400)
  const {
    body: { photo },
  } = parseReq(req, photoSchema)
  if (photo.length > MAX_BASE64_LENGTH) return res.sendStatus(413)
  const jpeg = Buffer.from(photo, UPLOAD_ENCODING_BASE64)
  if (jpeg.length > MAX_PHOTO_BYTES) return res.sendStatus(413)
  // Only its owner is shown the photo, always as image/jpeg
  if (!jpeg.subarray(0, 3).equals(JPEG_START)) return res.sendStatus(400)
  await ProfilePhoto.set(SessionManager.getLoggedInUserId(req.session), jpeg)
  res.sendStatus(204)
}

async function deletePhoto(req, res) {
  await ProfilePhoto.remove(SessionManager.getLoggedInUserId(req.session))
  res.sendStatus(204)
}

export default {
  getPhoto: expressify(getPhoto),
  setPhoto: expressify(setPhoto),
  deletePhoto: expressify(deletePhoto),
}
