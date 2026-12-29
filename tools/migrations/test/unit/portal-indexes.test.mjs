import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { registerHooks } from 'node:module'
import { pathToFileURL } from 'node:url'
import Path from 'node:path'

const MIGRATIONS_DIR = Path.resolve(import.meta.dirname, '../..')
const MONGODB_URL = pathToFileURL(
  Path.join(MIGRATIONS_DIR, 'lib/mongodb.mjs')
).href

function createFakeCollection(initialDocs = null) {
  // null models a collection that does not exist yet on disk
  let docs = initialDocs === null ? null : [...initialDocs]
  const indexes = new Map([['_id_', { name: '_id_', key: { _id: 1 } }]])

  return {
    get exists() {
      return docs !== null
    },
    get docs() {
      return docs ?? []
    },
    get indexes() {
      return indexes
    },
    async createIndex(key, options = {}) {
      if (docs === null) {
        docs = []
      }
      if (options.unique) {
        const seen = new Set()
        const fields = Object.keys(key)
        for (const doc of docs) {
          const tuple = JSON.stringify(fields.map(field => doc[field]))
          if (seen.has(tuple)) {
            const err = new Error(`E11000 duplicate key error on ${tuple}`)
            err.code = 11000
            throw err
          }
          seen.add(tuple)
        }
      }
      const name = options.name
      indexes.set(name, { ...options, key })
      return name
    },
    async dropIndex(name) {
      if (!indexes.has(name)) {
        const err = new Error(`index not found: ${name}`)
        err.code = 27
        throw err
      }
      indexes.delete(name)
    },
  }
}

const collections = new Map()
globalThis.__testGetCollection = async name => {
  if (!collections.has(name)) {
    collections.set(name, createFakeCollection(null))
  }
  return collections.get(name)
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    const resolved = nextResolve(specifier, context)
    if (resolved.url === MONGODB_URL) {
      return {
        url: 'data:text/javascript,export const db = {}; export const getCollectionNames = async () => []; export const getCollectionInternal = name => globalThis.__testGetCollection(name);',
        shortCircuit: true,
      }
    }
    return resolved
  },
})

async function loadMigration(file) {
  return (await import(pathToFileURL(Path.join(MIGRATIONS_DIR, file)).href))
    .default
}

describe('Portal collection index migrations', function () {
  it('indexes storageQuotas.userId when the collection does not exist yet and when a user has duplicate rows', async function () {
    const migration = await loadMigration(
      '20261229120000_create-storage-quotas-user-id-index.mjs'
    )
    assert.deepEqual(migration.tags, ['server-ce', 'server-pro'])

    const missing = createFakeCollection(null)
    collections.set('storageQuotas', missing)
    await migration.migrate()
    assert.equal(missing.exists, true)
    assert.deepEqual(missing.indexes.get('userId_1')?.key, { userId: 1 })
    assert.equal(missing.indexes.get('userId_1')?.background, true)
    await migration.rollback()
    assert.equal(missing.indexes.has('userId_1'), false)

    const duplicates = createFakeCollection([
      { _id: '1', userId: 'u1', quotaMB: 500 },
      { _id: '2', userId: 'u1', quotaMB: 1000 },
    ])
    collections.set('storageQuotas', duplicates)
    await migration.migrate()
    assert.deepEqual(duplicates.indexes.get('userId_1')?.key, { userId: 1 })
    assert.equal(duplicates.docs.length, 2)
  })

  it('indexes trashTimes.projectId and trashedAt when the collection does not exist yet and when a project has duplicate rows', async function () {
    const migration = await loadMigration(
      '20261229120001_create-trash-times-indexes.mjs'
    )
    assert.deepEqual(migration.tags, ['server-ce', 'server-pro'])

    const missing = createFakeCollection(null)
    collections.set('trashTimes', missing)
    await migration.migrate()
    assert.equal(missing.exists, true)
    assert.deepEqual(missing.indexes.get('projectId_1')?.key, { projectId: 1 })
    assert.deepEqual(missing.indexes.get('trashedAt_1')?.key, { trashedAt: 1 })
    assert.equal(missing.indexes.get('projectId_1')?.background, true)
    assert.equal(missing.indexes.get('trashedAt_1')?.background, true)
    await migration.rollback()
    assert.equal(missing.indexes.has('projectId_1'), false)
    assert.equal(missing.indexes.has('trashedAt_1'), false)

    const duplicates = createFakeCollection([
      { _id: '1', projectId: 'p1', trashedAt: new Date(1) },
      { _id: '2', projectId: 'p1', trashedAt: new Date(2) },
    ])
    collections.set('trashTimes', duplicates)
    await migration.migrate()
    assert.deepEqual(duplicates.indexes.get('projectId_1')?.key, {
      projectId: 1,
    })
    assert.deepEqual(duplicates.indexes.get('trashedAt_1')?.key, {
      trashedAt: 1,
    })
    assert.equal(duplicates.docs.length, 2)
  })
})
