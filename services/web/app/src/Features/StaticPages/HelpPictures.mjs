import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const HELP_PICTURES_DIR = fileURLToPath(
  new URL('../../../../public/img/help', import.meta.url)
)

const HELP_PICTURE_FILE_RE = /^([a-z0-9-]+)\.(webp|png)$/

export function readHelpPictures(dir = HELP_PICTURES_DIR) {
  const files = new Map()
  let entries
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (err) {
    if (err?.code === 'ENOENT' || err?.code === 'ENOTDIR') {
      return files
    }
    throw err
  }
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const match = HELP_PICTURE_FILE_RE.exec(entry.name)
    if (!match) continue
    const [, name, ext] = match
    try {
      if (fs.statSync(path.join(dir, entry.name)).size === 0) continue
    } catch {
      continue
    }
    // Prefer WebP when both WebP and PNG exist for the same step.
    if (!files.has(name) || ext === 'webp') {
      files.set(name, entry.name)
    }
  }
  return files
}

export function createHelpPictureLookup(dir = HELP_PICTURES_DIR) {
  const files = readHelpPictures(dir)
  return name =>
    typeof name === 'string' && files.has(name) ? files.get(name) : null
}
