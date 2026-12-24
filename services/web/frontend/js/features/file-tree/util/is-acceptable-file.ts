import { Minimatch } from 'minimatch'
import getMeta from '@/utils/meta'

let fileIgnoreMatcher: Minimatch

// A folder on someone's computer often holds what LaTeX wrote there. The names
// of the other files are not known here, see FileTypeManager.isBuildOutput.
const BUILD_OUTPUT_RX = /\.(log|out|nlo|ind|glo|gls|glg)$/i

export const isAcceptableFile = (name?: string, relativePath?: string) => {
  if (!fileIgnoreMatcher) {
    fileIgnoreMatcher = new Minimatch(
      getMeta('ol-ExposedSettings').fileIgnorePattern,
      { nocase: true, dot: true }
    )
  }

  if (!name) {
    // the file must have a name, of course
    return false
  }

  if (!relativePath) {
    // uploading an individual file, so allow anything
    return true
  }

  // uploading a file in a folder, so exclude unwanted file paths
  return !(
    fileIgnoreMatcher.match(relativePath + '/' + name) ||
    BUILD_OUTPUT_RX.test(name)
  )
}
