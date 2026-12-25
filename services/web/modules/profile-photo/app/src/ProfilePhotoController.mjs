import { expressify } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import ProfilePhoto from './ProfilePhoto.mjs'

const JPEG_START = Buffer.from([0xff, 0xd8, 0xff])

async function getPhoto(req, res) {
  const jpeg = await ProfilePhoto.get(
    SessionManager.getLoggedInUserId(req.session)
  )
  res.setHeader('Cache-Control', 'private, no-store')
  if (!jpeg) return res.sendStatus(204)
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.type('image/jpeg').send(jpeg)
}

async function setPhoto(req, res) {
  // The body is only a Buffer when it was sent as image/jpeg
  if (
    !Buffer.isBuffer(req.body) ||
    !req.body.subarray(0, 3).equals(JPEG_START)
  ) {
    return res.sendStatus(400)
  }
  await ProfilePhoto.set(
    SessionManager.getLoggedInUserId(req.session),
    req.body
  )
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
