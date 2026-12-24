// Runs inside the app container, from services/history-v1, with its MongoDB and
// its files: which parts of a project history the nightly clean-up removes.
// The "Server image" workflow pipes this file into node.
'use strict'

const assert = require('node:assert/strict')
const { ObjectId } = require('mongodb')
const { Chunk, History, Snapshot } = require('overleaf-editor-core')
const { chunkStore, historyStore, mongodb } = require('./storage')
const backend = require('./storage/lib/chunk_store/mongo')

const DAY = 24 * 60 * 60 * 1000
const projectId = new ObjectId().toString()
const emptyChunk = version =>
  new Chunk(new History(new Snapshot(), []), version)

async function addChunk(version, state, ageInDays) {
  const chunk = emptyChunk(version)
  const chunkId = await backend.insertPendingChunk(projectId, chunk)
  await historyStore.storeRaw(projectId, chunkId, chunk.getHistory().toRaw())
  await mongodb.chunks.updateOne(
    { _id: new ObjectId(chunkId) },
    { $set: { state, updatedAt: new Date(Date.now() - ageInDays * DAY) } }
  )
  return { chunk, chunkId }
}

async function exists({ chunkId }) {
  const record = await mongodb.chunks.findOne({ _id: new ObjectId(chunkId) })
  const file = await historyStore.loadRaw(projectId, chunkId).then(
    () => true,
    () => false
  )
  assert.equal(record != null, file, 'the record and the file go together')
  return file
}

async function main() {
  const kept = {
    'the newest part': await addChunk(5, 'active', 400),
    'an older part that is still used': await addChunk(0, 'closed', 400),
    'a part replaced a moment ago': await addChunk(0, 'deleted', 0),
    'a part that is being saved': await addChunk(9, 'pending', 0),
  }
  const removed = {
    'a part replaced two days ago': await addChunk(0, 'deleted', 2),
    'a part whose save never finished': await addChunk(9, 'pending', 2),
  }
  await chunkStore.deleteOldChunks()
  for (const [name, chunk] of Object.entries(kept)) {
    assert.equal(await exists(chunk), true, `${name} has to stay`)
  }
  for (const [name, chunk] of Object.entries(removed)) {
    assert.equal(await exists(chunk), false, `${name} has to go`)
  }

  // A save that was held up for days and finishes while the clean-up runs:
  // whichever comes first wins, and the project never points to a missing file
  const late = await addChunk(20, 'pending', 2)
  const batch = await backend.getOldChunksBatch(1000, DAY / 1000)
  assert.ok(batch.some(({ chunkId }) => chunkId === late.chunkId))
  await assert.rejects(
    backend.confirmCreate(projectId, late.chunk, late.chunkId),
    /pending chunk not found/,
    'a part that is about to be removed cannot be used any more'
  )
  const saved = await addChunk(30, 'pending', 2)
  await backend.confirmCreate(projectId, saved.chunk, saved.chunkId)
  await chunkStore.deleteOldChunks()
  assert.equal(await exists(saved), true, 'a part that was saved has to stay')
  assert.equal(await exists(late), false)

  // Leave nothing behind
  await mongodb.chunks.updateMany(
    { projectId: new ObjectId(projectId) },
    { $set: { state: 'deleted', updatedAt: new Date(0) } }
  )
  await chunkStore.deleteOldChunks()
  console.log('The history clean-up removes only what nothing uses')
}

main().then(
  () => process.exit(),
  err => {
    console.error(err)
    process.exit(1)
  }
)
