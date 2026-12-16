import minimist from 'minimist'
import { db, ObjectId } from '../../../app/src/infrastructure/mongodb.mjs'

async function main() {
  const argv = minimist(process.argv.slice(2), {
    string: ['user-id', 'compile-timeout'],
  })

  const { 'user-id': userId, 'compile-timeout': rawCompileTimeout } = argv
  const compileTimeout = parseInt(rawCompileTimeout, 10)
  if (
    !userId ||
    !ObjectId.isValid(userId) ||
    !rawCompileTimeout ||
    Number.isNaN(compileTimeout)
  ) {
    console.error(
      `Usage: node ${import.meta.filename} --user-id=5a9414f259776c7900b300e6 --compile-timeout=90`
    )
    process.exit(101)
  }

  if (compileTimeout < 1 || compileTimeout > 600) {
    console.error(
      `The compile timeout must be a positive number of seconds, below 10 minutes (600).`
    )
    process.exit(101)
  }

  const { matchedCount } = await db.users.updateOne(
    { _id: new ObjectId(userId) },
    { $set: { 'features.compileTimeout': compileTimeout } }
  )
  if (matchedCount === 0) {
    console.error(`No user found with id ${userId}. Nothing was changed.`)
    process.exit(101)
  }
}

main()
  .then(() => {
    console.error('Done.')
    process.exit(0)
  })
  .catch(err => {
    console.error(err)
    process.exit(1)
  })
