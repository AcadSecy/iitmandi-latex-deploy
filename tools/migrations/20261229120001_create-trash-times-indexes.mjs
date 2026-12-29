import Helpers from './lib/helpers.mjs'
import { getCollectionInternal } from './lib/mongodb.mjs'

const tags = ['server-ce', 'server-pro']

// Trash timestamps (modules/retention) are looked up and deleted by projectId
// whenever a project is trashed, restored, or expired, and swept by trashedAt
// in the daily retention job. Non-unique so duplicate projectId records never
// block the migration or lose data. createIndex creates the collection if
// absent.
const indexes = [
  {
    name: 'projectId_1',
    key: { projectId: 1 },
  },
  {
    name: 'trashedAt_1',
    key: { trashedAt: 1 },
  },
]

const migrate = async () => {
  const trashTimes = await getCollectionInternal('trashTimes')
  await Helpers.addIndexesToCollection(trashTimes, indexes)
}

const rollback = async () => {
  const trashTimes = await getCollectionInternal('trashTimes')
  await Helpers.dropIndexesFromCollection(trashTimes, indexes)
}

export default {
  tags,
  migrate,
  rollback,
}
