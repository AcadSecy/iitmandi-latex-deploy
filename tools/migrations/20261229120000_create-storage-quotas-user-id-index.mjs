import Helpers from './lib/helpers.mjs'
import { getCollectionInternal } from './lib/mongodb.mjs'

const tags = ['server-ce', 'server-pro']

// Storage quota overrides (modules/storage-quota) are looked up by userId on
// every storage check and updated or deleted by userId. Non-unique so the
// migration also succeeds when two records already exist for one person,
// without deleting an override. createIndex creates the collection if absent.
const indexes = [
  {
    name: 'userId_1',
    key: { userId: 1 },
  },
]

const migrate = async () => {
  const storageQuotas = await getCollectionInternal('storageQuotas')
  await Helpers.addIndexesToCollection(storageQuotas, indexes)
}

const rollback = async () => {
  const storageQuotas = await getCollectionInternal('storageQuotas')
  await Helpers.dropIndexesFromCollection(storageQuotas, indexes)
}

export default {
  tags,
  migrate,
  rollback,
}
