import crypto from 'node:crypto'
import Settings from '@overleaf/settings'
import UserCreator from '../../../../../app/src/Features/User/UserCreator.mjs'
import ThirdPartyIdentityManager from '../../../../../app/src/Features/User/ThirdPartyIdentityManager.mjs'
import Errors from '../../../../../app/src/Features/Errors/Errors.js'
import { ParallelLoginError } from '../../../../../app/src/Features/Authentication/AuthenticationErrors.mjs'
import UserSessionsManager from '../../../../../app/src/Features/User/UserSessionsManager.mjs'
import { User } from '../../../../../app/src/models/User.mjs'
import { verifiedEmail } from './OIDCIdentity.mjs'
import { OIDCSignInRefusedError } from './OIDCErrors.mjs'

function identityFromProfile(profile) {
  const { attUserId, allowedOIDCEmailDomains, requireHostedDomain } =
    Settings.oidc
  const email = verifiedEmail(
    profile,
    allowedOIDCEmailDomains,
    requireHostedDomain
  )
  const id = attUserId === 'email' ? email : profile?.[attUserId]
  if (!email || !id) throw new OIDCSignInRefusedError('account_not_allowed')
  return { email, id: String(id) }
}

function linkedIdentity(user, providerId) {
  return user.thirdPartyIdentifiers?.find(
    identity => identity.providerId === providerId
  )
}

async function findLinkedUser(providerId, id) {
  try {
    return await ThirdPartyIdentityManager.promises.login(providerId, id, null)
  } catch (error) {
    if (error instanceof Errors.ThirdPartyUserNotFoundError) return null
    throw error
  }
}

const OIDCAuthenticationManager = {
  async findOrCreateUser(profile, auditLog) {
    const { attAdmin, valAdmin, updateUserDetailsOnLogin, providerId } =
      Settings.oidc
    // Checked on every sign-in, so a linked account whose address leaves the
    // allowed domains is refused too
    const { email, id } = identityFromProfile(profile)
    const firstName = profile.name?.givenName || ''
    const lastName = profile.name?.familyName || ''
    let isAdmin = false
    if (attAdmin && valAdmin) {
      isAdmin =
        attAdmin === 'email'
          ? email === valAdmin.toLowerCase()
          : (profile[attAdmin] || profile._json?.[attAdmin]) === valAdmin
    }

    // The provider's id comes first: a changed address keeps its account
    let user = await findLinkedUser(providerId, id)
    const alreadyLinked = Boolean(user)
    if (!user) {
      user = await User.findOne({ email }).exec()
      const existed = Boolean(user)
      if (user) {
        // The address now belongs to another provider account, for example a
        // reassigned one. Its projects must not go to the new holder.
        const linked = linkedIdentity(user, providerId)
        if (linked && linked.externalUserId !== id) {
          throw new OIDCSignInRefusedError('account_conflict')
        }
        // finishLogin sends them to the page about the suspension
        if (user.suspended) return user
      } else if (
        await User.exists({ 'emails.email': email, email: { $ne: email } })
      ) {
        // Only a secondary address of some account, so not proof of ownership
        throw new OIDCSignInRefusedError('account_conflict')
      } else {
        try {
          user = await UserCreator.promises.createNewUser({
            email,
            first_name: firstName,
            last_name: lastName,
            isAdmin,
            holdingAccount: false,
            analyticsId: crypto.randomUUID(),
          })
        } catch (error) {
          if (error.code !== 11000) throw error
          // Either a parallel first sign-in made the account, or an older
          // account holds the address in another letter case
          if (await User.exists({ email })) throw new ParallelLoginError()
          throw new OIDCSignInRefusedError('account_conflict')
        }
      }
      // Whoever held this account before had not proved the address is theirs,
      // so their password and sessions end here. Administrators keep the
      // password: it is the way in when the provider cannot be reached. Done
      // before linking, so that a failure here is repeated, not skipped.
      if (existed && !user.isAdmin) {
        await User.updateOne(
          { _id: user._id },
          { $unset: { hashedPassword: '' } }
        ).exec()
        await UserSessionsManager.promises.removeSessionsFromRedis(user)
      }
      if (!linkedIdentity(user, providerId)) {
        await ThirdPartyIdentityManager.promises.link(
          user._id,
          providerId,
          id,
          null,
          { ...auditLog, initiatorId: user._id }
        )
      }
      // The provider has verified the address
      await User.updateOne(
        { _id: user._id, 'emails.email': email },
        { $set: { 'emails.$.confirmedAt': new Date() } }
      ).exec()
    }

    if (user.suspended) return user

    // A previous first sign-in may have linked the account before the
    // confirmation update failed; finish it now instead of leaving it unset
    if (
      alreadyLinked &&
      user.emails?.some(entry => entry.email === email && !entry.confirmedAt)
    ) {
      await User.updateOne(
        {
          _id: user._id,
          emails: { $elemMatch: { email, confirmedAt: null } },
        },
        { $set: { 'emails.$.confirmedAt': new Date() } }
      ).exec()
    }

    const userDetails = {}
    if (updateUserDetailsOnLogin && (firstName || lastName)) {
      if (firstName) userDetails.first_name = firstName
      if (lastName) userDetails.last_name = lastName
    }
    if (attAdmin && valAdmin) {
      user.isAdmin = isAdmin
      userDetails.isAdmin = isAdmin
    }
    const result = await User.updateOne(
      { _id: user._id, loginEpoch: user.loginEpoch },
      { $inc: { loginEpoch: 1 }, $set: userDetails },
      {}
    ).exec()
    if (result.modifiedCount !== 1) {
      throw new ParallelLoginError()
    }
    Object.assign(user, userDetails)
    return user
  },

  async linkAccount(userId, profile, auditLog) {
    const { providerId } = Settings.oidc
    const { id } = identityFromProfile(profile)
    const holder = await findLinkedUser(providerId, id)
    if (holder) {
      if (holder._id.toString() === userId.toString()) return
      throw new OIDCSignInRefusedError('account_conflict')
    }
    await ThirdPartyIdentityManager.promises.link(
      userId,
      providerId,
      id,
      null,
      auditLog
    )
  },
}

export default {
  promises: OIDCAuthenticationManager,
}
