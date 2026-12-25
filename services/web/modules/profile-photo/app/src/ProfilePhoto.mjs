import {
  getCollectionInternal,
  ObjectId,
} from '../../../../app/src/infrastructure/mongodb.mjs'

// One small JPEG per user, apart from the user record, which is read on every
// request
async function getCollection() {
  return await getCollectionInternal('profilePhotos')
}

async function get(userId) {
  const photos = await getCollection()
  const doc = await photos.findOne({ _id: new ObjectId(userId) })
  return doc?.jpeg.buffer ?? null
}

async function set(userId, jpeg) {
  const photos = await getCollection()
  await photos.updateOne(
    { _id: new ObjectId(userId) },
    { $set: { jpeg } },
    { upsert: true }
  )
}

async function remove(userId) {
  const photos = await getCollection()
  await photos.deleteOne({ _id: new ObjectId(userId) })
}

export default { get, set, remove }
