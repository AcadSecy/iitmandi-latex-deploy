// An in-memory stand-in for the userSnippets collection. It understands the
// queries and updates that MySnippets sends, with Mongo's meaning, and
// rejects anything else so that a new kind of query cannot pass unnoticed.

const same = (a, b) =>
  a != null && b != null && typeof a.equals === 'function'
    ? a.equals(b)
    : a === b

function matchesValue(value, condition) {
  if (condition && typeof condition === 'object' && '$ne' in condition) {
    return !same(value, condition.$ne)
  }
  return same(value, condition)
}

function matchesElement(element, spec) {
  return Object.entries(spec).every(([key, condition]) =>
    matchesValue(element[key], condition)
  )
}

function matchesArray(array, condition) {
  if ('$elemMatch' in condition) {
    return array.some(element => matchesElement(element, condition.$elemMatch))
  }
  if ('$not' in condition) return !matchesArray(array, condition.$not)
  throw new Error(`unexpected array condition ${JSON.stringify(condition)}`)
}

function matches(doc, filter) {
  return Object.entries(filter).every(([key, condition]) => {
    if (key === '_id') return same(doc._id, condition)
    if (key === '$and') return condition.every(part => matches(doc, part))
    if (key === 'snippets') return matchesArray(doc.snippets, condition)
    const position = /^snippets\.(\d+)$/.exec(key)
    if (position && '$exists' in condition) {
      return doc.snippets.length > Number(position[1]) === condition.$exists
    }
    if (key === 'snippets.name' && '$ne' in condition) {
      return !doc.snippets.some(snippet => snippet.name === condition.$ne)
    }
    throw new Error(`unexpected filter ${key}`)
  })
}

export default class FakeSnippetCollection {
  constructor() {
    this.docs = []
  }

  async findOne(filter) {
    const doc = this.docs.find(doc => matches(doc, filter))
    return doc
      ? { ...doc, snippets: doc.snippets.map(snippet => ({ ...snippet })) }
      : null
  }

  async updateOne(filter, update, options = {}) {
    let doc = this.docs.find(doc => matches(doc, filter))
    if (!doc && options.upsert) {
      doc = { _id: filter._id, ...update.$setOnInsert }
      this.docs.push(doc)
      return { matchedCount: 0, modifiedCount: 0, upsertedCount: 1 }
    }
    if (!doc) return { matchedCount: 0, modifiedCount: 0 }
    let modified = false
    for (const [operator, fields] of Object.entries(update)) {
      if (operator === '$setOnInsert') continue
      if (operator === '$push') {
        doc.snippets.push(fields.snippets)
        modified = true
      } else if (operator === '$pull') {
        const before = doc.snippets.length
        doc.snippets = doc.snippets.filter(
          snippet => !matchesElement(snippet, fields.snippets)
        )
        modified = doc.snippets.length < before
      } else if (operator === '$set') {
        const [filterSpec] = options.arrayFilters
        const target = doc.snippets.find(snippet =>
          matchesElement(snippet, { id: filterSpec['snippet.id'] })
        )
        for (const [path, value] of Object.entries(fields)) {
          target[path.replace('snippets.$[snippet].', '')] = value
        }
        modified = true
      } else {
        throw new Error(`unexpected update ${operator}`)
      }
    }
    return { matchedCount: 1, modifiedCount: modified ? 1 : 0 }
  }

  async deleteOne(filter) {
    const before = this.docs.length
    this.docs = this.docs.filter(doc => !matches(doc, filter))
    return { deletedCount: before - this.docs.length }
  }
}
