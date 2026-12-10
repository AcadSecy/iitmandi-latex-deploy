import Helpers from './lib/helpers.mjs'

const tags = ['server-ce', 'server-pro']

// A campus LDAP account (modules/authentication/ldap) is found by its
// directory entryUUID, stored lower case in campusLdapId, on every campus
// sign-in. This index serves that lookup and lets the database refuse a
// second account with the same entryUUID. Accounts without a campus identity,
// where campusLdapId is missing or null, are not in the index.
const indexes = [
  {
    name: 'campusLdapId_1',
    key: { campusLdapId: 1 },
    unique: true,
    partialFilterExpression: { campusLdapId: { $type: 'string' } },
  },
]

const migrate = async client => {
  const { db } = client
  await Helpers.addIndexesToCollection(db.users, indexes)
}

const rollback = async client => {
  const { db } = client
  await Helpers.dropIndexesFromCollection(db.users, indexes)
}

export default {
  tags,
  migrate,
  rollback,
}
