import Path from 'node:path'
import { fileURLToPath } from 'node:url'
import _ from 'lodash'
import crypto from 'crypto'
import Settings from '@overleaf/settings'
import Metrics from '@overleaf/metrics'
import logger from '@overleaf/logger'
import { User } from '../../../../app/src/models/User.mjs'
import { DeletedUser } from '../../../../app/src/models/DeletedUser.mjs'
import { DeletedProject } from '../../../../app/src/models/DeletedProject.mjs'
import { expressify, promiseMapSettledWithLimit } from '@overleaf/promise-utils'
import SessionManager from '../../../../app/src/Features/Authentication/SessionManager.mjs'
import UserRegistrationHandler from '../../../../app/src/Features/User/UserRegistrationHandler.mjs'
import EmailHandler from '../../../../app/src/Features/Email/EmailHandler.mjs'
import EmailHelper from '../../../../app/src/Features/Helpers/EmailHelper.mjs'
import OneTimeTokenHandler from '../../../../app/src/Features/Security/OneTimeTokenHandler.mjs'
import UserGetter from '../../../../app/src/Features/User/UserGetter.mjs'
import UserUpdater from '../../../../app/src/Features/User/UserUpdater.mjs'
import UserDeleter from '../../../../app/src/Features/User/UserDeleter.mjs'
import UserAuditLogHandler from '../../../../app/src/Features/User/UserAuditLogHandler.mjs'
import UserSessionsManager from '../../../../app/src/Features/User/UserSessionsManager.mjs'
import UserSettingsHelper from '../../../../app/src/Features/Project/UserSettingsHelper.mjs'
import ProjectDeleter from '../../../../app/src/Features/Project/ProjectDeleter.mjs'
import { DeletedProjectReasons } from '../../../../app/src/Features/Project/DeletedProjectReasons.mjs'
import ProjectGetter from '../../../../app/src/Features/Project/ProjectGetter.mjs'
import EditorRealTimeController from '../../../../app/src/Features/Editor/EditorRealTimeController.mjs'
import OwnershipTransferHandler from '../../../../app/src/Features/Collaborators/OwnershipTransferHandler.mjs'
import HttpErrorHandler from '../../../../app/src/Features/Errors/HttpErrorHandler.mjs'
import ErrorController from '../../../../app/src/Features/Errors/ErrorController.mjs'
import Errors, { OError } from '../../../../app/src/Features/Errors/Errors.js'
import { db, ObjectId } from '../../../../app/src/infrastructure/mongodb.mjs'
import Retention from '../../../retention/app/src/Retention.mjs'

const __dirname = Path.dirname(fileURLToPath(import.meta.url))

const externalAuth = process.env.EXTERNAL_AUTH
  ? process.env.EXTERNAL_AUTH.split(/\s+/).filter(m => m && m !== 'none')
  : []
const availableAuthMethods = ['local', ...externalAuth]

const userIsAdminUpdatedOnLogin = Object.fromEntries(
  availableAuthMethods.map(m => [
    m,
    Boolean(Settings[m]?.attAdmin) && Boolean(Settings[m]?.valAdmin),
  ])
)
const userDetailsUpdatedOnLogin = Object.fromEntries(
  availableAuthMethods.map(m => [
    m,
    Boolean(Settings[m]?.updateUserDetailsOnLogin),
  ])
)

async function _sendActivationEmail(idString) {
  const user = await User.findById(idString, { email: 1, _id: 0 }).lean()
  if (!user) {
    throw new OError('User does not exist, cannot send activation email', {
      userId: idString,
    })
  }
  // Without a mail server sendEmail only writes a line to the log
  if (!EmailHelper.canSendMail(Settings.email)) {
    throw new OError('No mail server is set, cannot send activation email')
  }
  const ONE_WEEK = 7 * 24 * 60 * 60 // seconds
  const token = await OneTimeTokenHandler.promises.getNewToken(
    'password',
    { user_id: idString, email: user.email },
    { expiresIn: ONE_WEEK }
  )
  const setNewPasswordUrl = `${Settings.siteUrl}/user/activate?token=${token}&user_id=${idString}`
  await EmailHandler.promises
    .sendEmail('registered', { to: user.email, setNewPasswordUrl })
    .catch(error => {
      throw new OError('Failed to send activation email', {
        error: error.message,
        email: user.email,
      })
    })
  return
}

function cleanupSession(req) {
  // cleanup redirects at the end of the redirect chain
  delete req.session.postCheckoutRedirect
  delete req.session.postLoginRedirect
  delete req.session.postOnboardingRedirect
}

async function manageUsersPage(req, res, next) {
  cleanupSession(req)

  const usersBlobPending = _getUsers().catch(err => {
    logger.err({ err }, 'users listing in background failed')
    return undefined
  })

  const prefetchedUsersBlob = await usersBlobPending

  Metrics.inc('user-list-prefetch-users', 1, {
    status: prefetchedUsersBlob ? 'success' : 'error',
  })

  const userId = SessionManager.getLoggedInUserId(req.session)
  const user = await User.findById(userId, 'ace signUpDate')

  const userSettings = await UserSettingsHelper.buildUserSettings(
    req,
    res,
    user
  )

  res.render(Path.resolve(__dirname, '../views/manage-users-react'), {
    title: 'Manage Users',
    userSettings,
    initialTheme: UserSettingsHelper.getInitialTheme(userSettings.overallTheme),
    prefetchedUsersBlob,
    availableAuthMethods,
    userDetailsUpdatedOnLogin,
    userIsAdminUpdatedOnLogin,
  })
}

async function registerNewUser(req, res, next) {
  const { email, isExternal, isAdmin } = req.body
  if (email == null || email === '') {
    return HttpErrorHandler.unprocessableEntity(
      req,
      res,
      'Email address is empty'
    )
  }
  if (isAdmin !== undefined && typeof isAdmin !== 'boolean') {
    return HttpErrorHandler.unprocessableEntity(req, res, 'invalid user update')
  }
  const isAdminValue = isAdmin === true
  delete req.body.isExternal
  req.body.password = crypto.randomBytes(32).toString('hex')
  req.body.analyticsId = crypto.randomUUID()

  let user
  let emailIsNotSent = false
  try {
    user = await UserRegistrationHandler.promises.registerNewUser(req.body)
  } catch (err) {
    if (err.message == 'EmailAlreadyRegistered') {
      return HttpErrorHandler.conflict(req, res, 'email_already_registered')
    }
    if (err.message === 'InvalidEmailError') {
      return HttpErrorHandler.unprocessableEntity(
        req,
        res,
        'email_address_is_invalid'
      )
    }
    if (err.message === 'InvalidPasswordError') {
      return HttpErrorHandler.unprocessableEntity(req, res, 'try_again')
    }
    OError.tag(err, 'error user registration', {
      email,
    })
    throw err
  }

  try {
    const reversedHostname = user.email
      .split('@')[1]
      .split('')
      .reverse()
      .join('')
    const update = {
      $set: {
        isAdmin: isAdminValue,
        emails: [
          { email: user.email, reversedHostname, confirmedAt: new Date() },
        ],
      },
    }
    if (isExternal) {
      update.$unset = { hashedPassword: '' }
    }
    if (isAdminValue) {
      await UserAuditLogHandler.promises.addEntry(
        user._id,
        'admin-granted',
        SessionManager.getLoggedInUserId(req.session),
        req.ip,
        {}
      )
    }
    await User.updateOne({ _id: user._id }, update).exec()

    if (!isExternal) {
      try {
        await _sendActivationEmail(user._id.toString())
      } catch (error) {
        logger.warn({ error })
        emailIsNotSent = true
      }
    }
  } catch (err) {
    OError.tag(err, 'error finishing user registration', {
      email: user.email,
    })
    throw err
  }

  const authMethods = isExternal ? [] : ['local']
  const allowUpdateDetails =
    authMethods.length === 0 ||
    !authMethods.every(m => userDetailsUpdatedOnLogin[m])
  const allowUpdateIsAdmin =
    authMethods.length === 0 ||
    !authMethods.every(m => userIsAdminUpdatedOnLogin[m])
  const { id, first_name, last_name, signUpDate } = user
  const newUser = {
    id,
    email: user.email,
    firstName: first_name,
    lastName: last_name,
    isAdmin: isAdminValue,
    loginCount: 0,
    signUpDate,
    suspended: false,
    inactive: true,
    deleted: false,
    authMethods,
    allowUpdateDetails,
    allowUpdateIsAdmin,
  }
  res.json({ user: newUser, emailIsNotSent })
}

async function sendActivationEmail(req, res, next) {
  const { userId } = req.params
  try {
    await _sendActivationEmail(userId)
  } catch (err) {
    logger.warn({ err })
    return HttpErrorHandler.unprocessableEntity(
      req,
      res,
      'Error sending activation email. Please check your SMTP configuration.'
    )
  }
  res.sendStatus(200)
}

async function getUsersJson(req, res) {
  const { filters, page, sort } = req.body
  const usersPage = await _getUsers(filters, sort, page)
  res.json(usersPage)
}

const OBJECT_ID_RE = /^[0-9a-f]{24}$/i

async function activateAccountPage(req, res, next) {
  // An 'activation' is actually just a password reset on an account that
  // was set with a random password originally.
  if (req.query.user_id == null || req.query.token == null) {
    return ErrorController.notFound(req, res)
  }

  if (typeof req.query.user_id !== 'string') {
    return ErrorController.forbidden(req, res)
  }

  if (
    !OBJECT_ID_RE.test(req.query.user_id) ||
    typeof req.query.token !== 'string' ||
    !req.query.token
  ) {
    return ErrorController.notFound(req, res)
  }

  const userId = req.query.user_id.toLowerCase()
  const tokenDoc = await db.tokens.findOne(
    {
      use: 'password',
      token: req.query.token,
      'data.user_id': userId,
      expiresAt: { $gt: new Date() },
      usedAt: { $exists: false },
      peekCount: { $not: { $gte: OneTimeTokenHandler.MAX_PEEKS } },
    },
    { projection: { _id: 1 } }
  )

  if (!tokenDoc) {
    return ErrorController.notFound(req, res)
  }

  const user = await UserGetter.promises.getUser(userId, {
    email: 1,
    suspended: 1,
  })

  if (!user || user.suspended) {
    return ErrorController.notFound(req, res)
  }

  req.session.doLoginAfterPasswordReset = true

  res.render(Path.resolve(__dirname, '../views/activate'), {
    title: 'activate_account',
    email: user.email,
    token: req.query.token,
  })
}

async function _getUsers(
  filters = {},
  sort = { by: 'name', order: 'asc' },
  page = { size: 20 }
) {
  const projection = {
    _id: 1,
    email: 1,
    'emails.email': 1,
    first_name: 1,
    last_name: 1,
    lastActive: 1,
    lastLoggedIn: 1,
    signUpDate: 1,
    loginCount: 1,
    isAdmin: 1,
    hashedPassword: 1,
    campusLdapId: 1,
    samlIdentifiers: 1,
    thirdPartyIdentifiers: 1,
    suspended: 1,
  }
  const projectionDeleted = {}
  for (const key of Object.keys(projection)) {
    projectionDeleted[key] = `$user.${key}`
  }
  delete projectionDeleted['emails.email']
  projectionDeleted.emails = '$user.emails.email'
  projectionDeleted.deletedAt = '$deleterData.deletedAt'

  const activeUsers = await UserGetter.promises.getUsers({}, projection)
  const deletedUsers = await DeletedUser.aggregate([
    { $match: { user: { $type: 'object' } } },
    { $project: projectionDeleted },
  ])

  const allUsers = [...activeUsers, ...deletedUsers]

  const formattedUsers = _formatUsers(allUsers)
  const filteredUsers = _applyFilters(formattedUsers, filters)
  const users = _sortAndPaginate(filteredUsers, sort, page)

  return {
    totalSize: filteredUsers.length,
    users,
  }
}

function _formatUsers(users) {
  const formattedUsers = []
  const yearAgo = new Date()
  yearAgo.setFullYear(yearAgo.getFullYear() - 1)

  for (const user of users) {
    formattedUsers.push(_formatUserInfo(user, yearAgo))
  }

  return formattedUsers
}

function _applyFilters(users, filters) {
  if (!_hasActiveFilter(filters)) {
    return users
  }
  return users.filter(user => _matchesFilters(user, filters))
}

function _sortAndPaginate(users, sort, page) {
  if (
    (sort.by &&
      !['lastActive', 'signUpDate', 'email', 'name', 'deletedAt'].includes(
        sort.by
      )) ||
    (sort.order && !['asc', 'desc'].includes(sort.order))
  ) {
    throw new OError('Invalid sorting criteria', { sort })
  }

  const LAST = '\uffff'
  const nameKey = value => (value?.trim() ? value : LAST)
  const sortedUsers =
    sort.by === 'name'
      ? [...users].sort(
          (a, b) =>
            nameKey(a.lastName).localeCompare(nameKey(b.lastName), undefined, {
              sensitivity: 'base',
            }) ||
            nameKey(a.firstName).localeCompare(
              nameKey(b.firstName),
              undefined,
              { sensitivity: 'base' }
            ) ||
            nameKey(a.email).localeCompare(nameKey(b.email), undefined, {
              sensitivity: 'base',
            })
        )
      : _.orderBy(
          users,
          [
            u => {
              const key = sort.by || 'signUpDate'
              const value = u[key]
              return typeof value === 'string'
                ? (value ?? LAST).toLowerCase()
                : value
            },
          ],
          [sort.order || 'desc']
        )
  if (sort.by === 'name' && sort.order === 'desc') sortedUsers.reverse()
  return sortedUsers
}

function _getAuthPermissions(user) {
  const authMethods = []
  if (availableAuthMethods.includes('local') && user.hashedPassword)
    authMethods.push('local')
  if (availableAuthMethods.includes('saml') && user.samlIdentifiers?.length)
    authMethods.push('saml')
  if (
    availableAuthMethods.includes('oidc') &&
    user.thirdPartyIdentifiers?.length
  )
    authMethods.push('oidc')
  // If none of the above, mark as LDAP
  if (
    availableAuthMethods.includes('ldap') &&
    authMethods.length === 0 &&
    (user.campusLdapId || user.loginCount !== 0)
  )
    authMethods.push('ldap')

  // if not all user's authentications methods update a property on login, allow admin to update that property
  const allowUpdateDetails =
    authMethods.length === 0 ||
    !authMethods.every(m => userDetailsUpdatedOnLogin[m])
  const allowUpdateIsAdmin =
    authMethods.length === 0 ||
    !authMethods.every(m => userIsAdminUpdatedOnLogin[m])

  return { authMethods, allowUpdateDetails, allowUpdateIsAdmin }
}

function _formatUserInfo(user, maxDate) {
  const { authMethods, allowUpdateDetails, allowUpdateIsAdmin } =
    _getAuthPermissions(user)

  const emails = Array.isArray(user.emails)
    ? user.emails
        .map(entry => (typeof entry === 'string' ? entry : entry?.email))
        .filter(
          email => typeof email === 'string' && email && email !== user.email
        )
    : []

  return {
    id: user._id.toString(),
    email: user.email,
    ...(emails.length && { emails }),
    firstName: user.first_name,
    lastName: user.last_name,
    isAdmin: user.isAdmin,
    loginCount: user.loginCount,
    signUpDate: user.signUpDate,
    lastActive: user.lastActive,
    lastLoggedIn: user.lastLoggedIn,
    authMethods,
    allowUpdateDetails,
    allowUpdateIsAdmin,
    ...(user.suspended && { suspended: user.suspended }),
    inactive: !user.lastActive || user.lastActive < maxDate,
    ...(user.deletedAt && { deletedAt: user.deletedAt }),
    deleted: Boolean(user.deletedAt),
  }
}

function _matchesFilters(user, filters) {
  const search = filters.search?.trim().toLowerCase()
  if (search) {
    // someone without a name yet is found by their address only
    const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ')
    const found = [user.email, ...(user.emails || []), fullName].some(text =>
      text?.toLowerCase().includes(search)
    )
    if (!found) return false
  }
  // Deleted users only match the 'deleted' filter
  if (user.deleted) return Boolean(filters.deleted)
  if (filters.all) return true
  if (filters.admin) return user.isAdmin
  if (filters.inactive && !user.inactive) return false
  if (filters.suspended && !user.suspended) return false
  for (const method of availableAuthMethods) {
    if (filters[method] && !user.authMethods.includes(method)) {
      return false
    }
  }
  return true
}

function _hasActiveFilter(filters) {
  return Boolean(
    filters.deleted ||
    filters.all ||
    filters.admin ||
    filters.inactive ||
    filters.suspended ||
    filters.local ||
    filters.saml ||
    filters.oidc ||
    filters.ldap ||
    filters.search?.trim().length
  )
}

function _sameId(a, b) {
  return (
    a != null &&
    b != null &&
    String(a).trim().toLowerCase() === String(b).trim().toLowerCase()
  )
}

async function deleteUser(req, res, next) {
  const deleterUserId = SessionManager.getLoggedInUserId(req.session)
  const { userId } = req.params
  const { sendEmail, toUserId } = req.body

  logger.debug(
    { deleterUserId, userId },
    'admin is trying to delete user account'
  )

  if (_sameId(userId, deleterUserId)) {
    const message = req.i18n.translate('cannot_delete_own_account')
    return HttpErrorHandler.unprocessableEntity(req, res, message)
  }

  let targetUser
  try {
    targetUser = await User.findById(userId, {
      isAdmin: 1,
      suspended: 1,
    }).exec()
  } catch (err) {
    logger.warn({ deleterUserId, userId }, err.message)
    const message = 'Something went wrong. Does the account still exist?'
    return HttpErrorHandler.unprocessableEntity(req, res, message)
  }

  if (!targetUser) {
    const message = 'Something went wrong. Does the account still exist?'
    return HttpErrorHandler.unprocessableEntity(req, res, message)
  }

  if (targetUser.isAdmin && !targetUser.suspended) {
    const otherAdmins = await User.countDocuments({
      isAdmin: true,
      suspended: { $ne: true },
      _id: { $ne: userId },
    })
    if (otherAdmins === 0) {
      const message = req.i18n.translate('cannot_delete_last_admin')
      return HttpErrorHandler.unprocessableEntity(req, res, message)
    }
  }

  let transferredProjects = []
  if (toUserId) {
    try {
      transferredProjects = await db.projects
        .find({ owner_ref: new ObjectId(userId) }, { projection: { _id: 1 } })
        .toArray()
      await OwnershipTransferHandler.promises.transferAllProjectsToUser({
        fromUserId: userId,
        toUserId,
        ipAddress: req.ip,
      })
    } catch (err) {
      logger.warn({ userId, toUserId }, err.message)
      const message = 'Failed to transfer projects ownership'
      return HttpErrorHandler.unprocessableEntity(req, res, message)
    }
  }

  try {
    await UserDeleter.promises.deleteUser(userId, {
      deleterUser: { _id: deleterUserId },
      ipAddress: req.ip,
      skipEmail: !sendEmail,
    })
  } catch (err) {
    logger.warn({ deleterUserId, userId }, err.message)
    // The account is still there: give its projects back. Only these, since the
    // new owner has projects of their own.
    for (const { _id: projectId } of transferredProjects) {
      try {
        await OwnershipTransferHandler.promises.transferOwnership(
          projectId,
          userId,
          {
            allowTransferToNonCollaborators: true,
            skipEmails: true,
            ipAddress: req.ip,
          }
        )
      } catch (e) {
        logger.warn(
          { projectId, toUserId, userId },
          'Failed to transfer the project ownership back: ' + e.message
        )
      }
    }
    const message = 'Something went wrong. Does the account still exist?'
    return HttpErrorHandler.unprocessableEntity(req, res, message)
  }

  const deletedUser = await DeletedUser.findOne(
    { 'user._id': userId },
    { 'deleterData.deletedAt': 1 }
  ).lean()

  res.json({ deletedAt: deletedUser.deleterData.deletedAt })
}

async function purgeDeletedUser(req, res, next) {
  const deleterUserId = SessionManager.getLoggedInUserId(req.session)
  const userId = req.params.userId

  logger.debug(
    { deleterUserId, userId },
    'admin is trying to purge deleted user account'
  )
  try {
    await UserDeleter.promises.expireDeletedUser(userId)
  } catch (err) {
    logger.warn({ deleterUserId, userId }, err.message)
    const message = 'Something went wrong. The user is already deleted?'
    return HttpErrorHandler.unprocessableEntity(req, res, message)
  }
  res.sendStatus(200)
}

async function restoreDeletedUser(req, res, next) {
  const restorerId = SessionManager.getLoggedInUserId(req.session)
  const userId = req.params.userId

  logger.debug(
    { restorerId, userId },
    'admin is trying to restore deleted user'
  )

  let userData
  try {
    const deletedEntry = await DeletedUser.findOne({
      'user._id': userId,
    }).lean()
    userData = deletedEntry?.user
    if (!userData) {
      const message = 'Something went wrong. The user is purged?'
      return HttpErrorHandler.unprocessableEntity(req, res, message)
    }

    const addresses = [
      ...new Set(
        [
          userData.email,
          ...(Array.isArray(userData.emails)
            ? userData.emails.map(entry => entry?.email)
            : []),
        ].filter(Boolean)
      ),
    ]
    const exists = await User.findOne(
      {
        $or: [
          { email: { $in: addresses } },
          { 'emails.email': { $in: addresses } },
        ],
      },
      { _id: 1 }
    ).lean()
    if (exists) {
      const message = req.i18n.translate('email_already_registered')
      return HttpErrorHandler.conflict(req, res, message)
    }

    userData.suspended = false
    await User.create(userData)
    await DeletedUser.deleteOne({ 'user._id': userId })
  } catch (err) {
    if (err?.code === 11000) {
      const message =
        err.keyPattern && '_id' in err.keyPattern
          ? 'The account has already been restored.'
          : !err.keyPattern ||
              'email' in err.keyPattern ||
              'emails.email' in err.keyPattern
            ? req.i18n.translate('email_already_registered')
            : 'The account conflicts with an existing account.'
      return HttpErrorHandler.conflict(req, res, message)
    }
    const message = req.i18n.translate('generic_something_went_wrong')
    return HttpErrorHandler.legacyInternal(
      req,
      res,
      message,
      OError.tag(err, 'problem restoring deleted user', {
        userId,
      })
    )
  }

  try {
    await UserAuditLogHandler.promises.addEntry(
      userData._id,
      'restore-account',
      restorerId,
      req.ip,
      {}
    )
  } catch (err) {
    // The account is back: go on with its projects
    logger.error({ err, userId, restorerId }, 'restored account not logged')
  }

  const failedProjectIds = []
  let projectListFailed = false
  try {
    const projects = await DeletedProject.find({
      'project.owner_ref': userId,
      'deleterData.deletedReason': DeletedProjectReasons.ACCOUNT_DELETION,
    }).exec()
    logger.info(
      { userId, projectCount: projects.length },
      'found user projects to restore'
    )
    const results = await promiseMapSettledWithLimit(
      5,
      projects,
      async project => {
        const projectId = project.deleterData.deletedProjectId
        await ProjectDeleter.promises.undeleteProject(projectId, {
          suffix: '',
        })
        try {
          await Retention.recordRestored(projectId, userData._id)
        } catch (err) {
          logger.warn(
            { err, userId, projectId },
            'could not clear trash date for restored project'
          )
        }
      }
    )
    for (const [i, result] of results.entries()) {
      if (result.status === 'rejected') {
        const projectId = projects[i].deleterData.deletedProjectId
        failedProjectIds.push(projectId.toString())
        logger.error(
          { err: result.reason, userId, projectId },
          'could not restore project for deleted user'
        )
      }
    }
  } catch (err) {
    projectListFailed = true
    logger.error({ err, userId }, 'could not list projects to restore')
  }

  return res.json({
    restoredId: userData._id.toString(),
    email: userData.email,
    ...(failedProjectIds.length && { failedProjectIds }),
    ...(projectListFailed && { projectListFailed: true }),
  })
}

// The flag alone only stops the next sign-in, so end what is open now too
async function _suspendUser(userId, auditLog) {
  try {
    await UserUpdater.promises.suspendUser(userId, auditLog)
  } catch (err) {
    if (!(err instanceof Errors.NotFoundError)) throw err
    // Suspended already: an earlier attempt may have stopped before this
    await UserSessionsManager.promises.removeSessionsFromRedis({ _id: userId })
  }
  // An open editor keeps its connection without a session. This event closes
  // it for this one person; they stay a member of the project.
  const projects = await ProjectGetter.promises.findAllUsersProjects(userId, {
    _id: 1,
  })
  for (const { _id: projectId } of Object.values(projects).flat()) {
    EditorRealTimeController.emitToRoom(
      projectId,
      'userRemovedFromProject',
      userId
    )
  }
}

// What the admin pages can change about a person. Everything else in the user's
// record has its own page or is set by the server.
const UPDATABLE_FIELDS = {
  firstName: 'string',
  lastName: 'string',
  email: 'string',
  isAdmin: 'boolean',
  suspended: 'boolean',
}

function _isValidUserUpdate(body) {
  return (
    body != null &&
    typeof body === 'object' &&
    !Array.isArray(body) &&
    Object.entries(body).every(
      ([key, value]) =>
        Object.hasOwn(UPDATABLE_FIELDS, key) &&
        typeof value === UPDATABLE_FIELDS[key]
    )
  )
}

async function updateUser(req, res, next) {
  const userId = req.params.userId.toLowerCase()
  const actorUserId = SessionManager.getLoggedInUserId(req.session)
  req.logger.addFields({ actorUserId })
  const { body } = req

  if (!_isValidUserUpdate(body)) {
    return HttpErrorHandler.unprocessableEntity(req, res, 'invalid user update')
  }

  const updatesInput = { ...body }
  if ('firstName' in updatesInput) {
    updatesInput.first_name = updatesInput.firstName
    delete updatesInput.firstName
  }
  if ('lastName' in updatesInput) {
    updatesInput.last_name = updatesInput.lastName
    delete updatesInput.lastName
  }

  const suspend = updatesInput.suspended === true
  const removeAdmin = updatesInput.isAdmin === false
  if (suspend && _sameId(userId, actorUserId)) {
    // It would log out the only person who may be able to undo it
    const message = req.i18n.translate('cannot_suspend_own_account')
    return HttpErrorHandler.unprocessableEntity(req, res, message)
  }
  if (removeAdmin && _sameId(userId, actorUserId)) {
    const message = req.i18n.translate('cannot_remove_own_admin')
    return HttpErrorHandler.unprocessableEntity(req, res, message)
  }

  const projection = Object.fromEntries(
    Object.keys(updatesInput).map(k => [k, 1])
  )
  const checkDetails =
    'first_name' in updatesInput || 'last_name' in updatesInput
  const checkIsAdmin = 'isAdmin' in updatesInput
  if (checkDetails || checkIsAdmin) {
    projection.hashedPassword = 1
    projection.samlIdentifiers = 1
    projection.thirdPartyIdentifiers = 1
    projection.campusLdapId = 1
    projection.loginCount = 1
  }
  if (suspend || removeAdmin) {
    projection.isAdmin = 1
    projection.suspended = 1
  }
  const user = await User.findById(userId, projection).exec()

  if (!user) {
    throw new OError('problem updating user settings', { userId })
  }

  if (checkDetails || checkIsAdmin) {
    const { allowUpdateDetails, allowUpdateIsAdmin } =
      _getAuthPermissions(user)
    const changesDetails =
      ('first_name' in updatesInput &&
        updatesInput.first_name.trim() !== (user.first_name ?? '')) ||
      ('last_name' in updatesInput &&
        updatesInput.last_name.trim() !== (user.last_name ?? ''))
    const changesIsAdmin =
      checkIsAdmin && updatesInput.isAdmin !== Boolean(user.isAdmin)
    if (
      (changesDetails && !allowUpdateDetails) ||
      (changesIsAdmin && !allowUpdateIsAdmin)
    ) {
      return HttpErrorHandler.unprocessableEntity(
        req,
        res,
        'invalid user update'
      )
    }
  }

  if ((suspend || removeAdmin) && user.isAdmin && !user.suspended) {
    const otherAdmins = await User.countDocuments({
      isAdmin: true,
      suspended: { $ne: true },
      _id: { $ne: userId },
    })
    if (otherAdmins === 0) {
      const message = req.i18n.translate('cannot_remove_last_admin')
      return HttpErrorHandler.unprocessableEntity(req, res, message)
    }
  }

  let emailIsUpdated = false
  const newEmail = updatesInput.email?.trim().toLowerCase()
  if (newEmail != null && newEmail !== user.email) {
    // email is updated
    if (EmailHelper.parseEmail(newEmail) == null) {
      const message = req.i18n.translate('email_address_is_invalid')
      return HttpErrorHandler.unprocessableEntity(req, res, message)
    }
    const auditLog = { initiatorId: actorUserId, ipAddress: req.ip }

    try {
      await UserUpdater.promises.changeEmailAddress(userId, newEmail, auditLog)
      emailIsUpdated = true
    } catch (err) {
      if (err instanceof Errors.EmailExistsError) {
        const message = req.i18n.translate('email_already_registered')
        return HttpErrorHandler.conflict(req, res, message)
      } else {
        const message = req.i18n.translate('problem_changing_email_address')
        return HttpErrorHandler.legacyInternal(
          req,
          res,
          message,
          OError.tag(err, 'problem changing email address', {
            userId,
            newEmail,
          })
        )
      }
    }
    if (userId == actorUserId) {
      SessionManager.setInSessionUser(req.session, { email: newEmail })
    }
  }

  const update = {}
  const unsuspend = updatesInput.suspended === false && Boolean(user.suspended)

  for (let [key, value] of Object.entries(updatesInput)) {
    if (key === 'email' || (key === 'suspended' && (suspend || unsuspend)))
      continue

    const newValue = typeof value === 'string' ? value.trim() : value
    if (newValue === user[key]) continue

    update[key] = newValue
  }

  const revokedAdmin = update.isAdmin === false && Boolean(user.isAdmin)
  if ('isAdmin' in update && update.isAdmin !== Boolean(user.isAdmin)) {
    // before the change, so that rights never change without a record
    await UserAuditLogHandler.promises.addEntry(
      userId,
      update.isAdmin ? 'admin-granted' : 'admin-revoked',
      actorUserId,
      req.ip,
      {}
    )
  }
  Object.assign(user, update)
  if (Object.keys(update).length > 0) {
    try {
      await user.save()
    } catch {
      throw new OError('problem updating user settings', { userId })
    }
  }

  if (suspend) {
    await _suspendUser(userId, { initiatorId: actorUserId, ip: req.ip })
    update.suspended = true
  } else if (unsuspend) {
    try {
      await UserUpdater.promises.unsuspendUser(userId, {
        initiatorId: actorUserId,
        ip: req.ip,
      })
    } catch (err) {
      if (!(err instanceof Errors.NotFoundError)) throw err
    }
    update.suspended = false
  }
  if (revokedAdmin && !suspend) {
    await UserSessionsManager.promises.removeSessionsFromRedis({ _id: userId })
  }

  if (userId == actorUserId) {
    const sessionUpdate = {}
    if (update.first_name != null) sessionUpdate.first_name = update.first_name
    if (update.last_name != null) sessionUpdate.last_name = update.last_name
    SessionManager.setInSessionUser(req.session, sessionUpdate)
  }

  if (emailIsUpdated) update.email = newEmail

  if (update.first_name != null) {
    update.firstName = update.first_name
    delete update.first_name
  }
  if (update.last_name != null) {
    update.lastName = update.last_name
    delete update.last_name
  }

  return res.json(update)
}

async function _getActivationLink(userId) {
  try {
    const tokenDoc = await db.tokens.findOne({
      use: 'password',
      'data.user_id': userId,
      expiresAt: { $gt: new Date() },
      usedAt: { $exists: false },
      peekCount: { $not: { $gte: OneTimeTokenHandler.MAX_PEEKS } },
    })
    if (!tokenDoc) {
      return null
    }
    return `${Settings.siteUrl}/user/activate?token=${tokenDoc.token}&user_id=${userId}`
  } catch (err) {
    logger.warn({ userId }, 'Failed to get activation link' + err.message)
    return null
  }
}

async function getAdditionalUserInfo(req, res, next) {
  const { userId } = req.params
  const activationLink = await _getActivationLink(userId)
  res.json({ activationLink })
}

export default {
  manageUsersPage: expressify(manageUsersPage),
  getUsersJson: expressify(getUsersJson),
  getAdditionalUserInfo: expressify(getAdditionalUserInfo),
  registerNewUser: expressify(registerNewUser),
  activateAccountPage: expressify(activateAccountPage),
  sendActivationEmail: expressify(sendActivationEmail),
  deleteUser: expressify(deleteUser),
  restoreDeletedUser: expressify(restoreDeletedUser),
  purgeDeletedUser: expressify(purgeDeletedUser),
  updateUser: expressify(updateUser),
}
