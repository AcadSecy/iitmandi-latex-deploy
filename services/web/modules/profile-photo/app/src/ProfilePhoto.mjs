import { db, ObjectId } from '../../../../app/src/infrastructure/mongodb.mjs'

async function get(userId) {
  const doc = await db.profilePhotos.findOne({ _id: new ObjectId(userId) })
  return doc ? Buffer.from(doc.jpeg.value()) : null
}

async function set(userId, jpeg) {
  await db.profilePhotos.updateOne(
    { _id: new ObjectId(userId) },
    { $set: { jpeg } },
    { upsert: true }
  )
}

async function remove(userId) {
  await db.profilePhotos.deleteOne({ _id: new ObjectId(userId) })
}

export default { get, set, remove }
