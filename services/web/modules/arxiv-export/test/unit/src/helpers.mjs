import { PassThrough, Readable } from 'node:stream'
import yauzl from 'yauzl'

export function doc(id, ...lines) {
  return { _id: { toString: () => id }, lines }
}

export function streamOf(text) {
  return Readable.from([Buffer.from(text)])
}

/**
 * The entries of a ZIP, name to text.
 *
 * @param {Buffer} buffer
 * @returns {Promise<Record<string, string>>}
 */
export function readZip(buffer) {
  return new Promise((resolve, reject) => {
    yauzl.fromBuffer(buffer, { lazyEntries: true }, (error, zipfile) => {
      if (error) return reject(error)
      const entries = {}
      zipfile.on('error', reject)
      zipfile.on('end', () => resolve(entries))
      zipfile.on('entry', entry => {
        zipfile.openReadStream(entry, (error, stream) => {
          if (error) return reject(error)
          const chunks = []
          stream.on('data', chunk => chunks.push(chunk))
          stream.on('error', reject)
          stream.on('end', () => {
            entries[entry.fileName] = Buffer.concat(chunks).toString()
            zipfile.readEntry()
          })
        })
      })
      zipfile.readEntry()
    })
  })
}

/**
 * A response that the ZIP can be piped into, with the parts of the express
 * API the controller uses.
 */
export function zipResponse() {
  const res = new PassThrough()
  const chunks = []
  res.on('data', chunk => chunks.push(chunk))
  res.headers = {}
  res.statusCode = 200
  res.setHeader = (name, value) => {
    res.headers[name.toLowerCase()] = value
  }
  res.contentType = type => {
    res.setHeader('Content-Type', type)
    return res
  }
  res.attachment = name => {
    res.setHeader('Content-Disposition', `attachment; filename="${name}"`)
    res.setHeader('Content-Type', 'application/zip')
    return res
  }
  res.status = code => {
    res.statusCode = code
    return res
  }
  res.send = body => {
    res.body = body
    res.end()
  }
  res.output = () => Buffer.concat(chunks)
  return res
}
