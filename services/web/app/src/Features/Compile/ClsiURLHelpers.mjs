import { zz } from '@overleaf/validation-tools'
import Settings from '@overleaf/settings'

export const COMPILE_LOG_FILE = 'output.log'
export const COMPILE_LOG_ALIAS = 'compile-log'

const COMPILE_LOG_OUTPUT_SUFFIX = `/output/${COMPILE_LOG_FILE}`

// Build zod schema once and use it below.
const schema = {
  compileBackendClass: zz.compileBackendClass(),
  optionalClsiServerId: zz.clsiServerId().optional(),
  projectIdOrSubmissionId: zz.objectId().or(zz.submissionId()),
  optionalUserId: zz.objectId().optional(),
  buildId: zz.buildId(),
  filepath: zz.filepath(),
}

/**
 * @param {string} projectIdOrSubmissionId
 * @param {string|null} userId
 * @param {string} buildId
 * @param {string} compileBackendClass
 * @param {string} clsiServerId
 * @return {URL}
 */
export function getOutputZipURL(
  projectIdOrSubmissionId,
  userId,
  buildId,
  compileBackendClass,
  clsiServerId
) {
  compileBackendClass = schema.compileBackendClass.parse(compileBackendClass)
  clsiServerId = schema.optionalClsiServerId.parse(clsiServerId)
  const url = new URL(Settings.apis.clsi.url)
  url.pathname = getFilePath(
    projectIdOrSubmissionId,
    userId,
    buildId,
    'output.zip'
  )
  url.searchParams.set('compileBackendClass', compileBackendClass)
  if (clsiServerId) url.searchParams.set('clsiserverid', clsiServerId)
  return url
}

/**
 * @param {string} projectIdOrSubmissionId
 * @param {string|null} userId
 * @param {string} buildId
 * @param {string} file
 * @param {string} clsiServerId
 * @return {URL}
 */
export function getOutputFileURL(
  projectIdOrSubmissionId,
  userId,
  buildId,
  file,
  clsiServerId
) {
  clsiServerId = schema.optionalClsiServerId.parse(clsiServerId)
  const url = new URL(Settings.apis.clsi.downloadHost)
  url.pathname = getFilePath(projectIdOrSubmissionId, userId, buildId, file)
    .split('/')
    .map(encodeURIComponent)
    .join('/')
  if (clsiServerId) url.searchParams.set('clsiserverid', clsiServerId)
  return url
}

/**
 * @param {string} projectIdOrSubmissionId
 * @param {string|null} userId
 * @param {string} buildId
 * @param {string} file
 * @return {string}
 */
export function getFilePath(projectIdOrSubmissionId, userId, buildId, file) {
  projectIdOrSubmissionId = schema.projectIdOrSubmissionId.parse(
    projectIdOrSubmissionId.toString()
  )
  userId = schema.optionalUserId.parse(userId?.toString())
  buildId = schema.buildId.parse(buildId)
  file = schema.filepath.parse(file)
  let path = `/project/${projectIdOrSubmissionId}`
  if (userId) {
    path += `/user/${userId}`
  }
  path += `/build/${buildId}/output/${file}`
  return path
}

/**
 * Return the public filename segment for an output file, aliasing
 * `output.log` to `compile-log` so public URLs do not end in `.log`.
 *
 * @param {string} path
 * @return {string}
 */
export function getPublicOutputFilename(path) {
  return path === COMPILE_LOG_FILE ? COMPILE_LOG_ALIAS : path
}

/**
 * Rewrite an output file's CLSI pathname for public browser access.
 *
 * @param {string} path
 * @param {string} pathname
 * @return {string}
 */
export function rewriteOutputFilePathname(path, pathname) {
  if (
    path === COMPILE_LOG_FILE &&
    pathname.endsWith(COMPILE_LOG_OUTPUT_SUFFIX)
  ) {
    return `${pathname.slice(0, -COMPILE_LOG_OUTPUT_SUFFIX.length)}/${COMPILE_LOG_ALIAS}`
  }
  return pathname
}

/**
 * Resolve a public output filename or alias back to the real output file name.
 *
 * @param {string} filename
 * @return {string}
 */
export function resolveOutputFilename(filename) {
  return filename === COMPILE_LOG_ALIAS ? COMPILE_LOG_FILE : filename
}
