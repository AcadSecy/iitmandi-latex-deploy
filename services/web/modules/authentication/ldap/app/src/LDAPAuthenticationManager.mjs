import crypto from 'node:crypto'
import Settings from '@overleaf/settings'
import UserCreator from '../../../../../app/src/Features/User/UserCreator.mjs'
import { ParallelLoginError } from '../../../../../app/src/Features/Authentication/AuthenticationErrors.mjs'
import { User } from '../../../../../app/src/models/User.mjs'
import { splitFullName } from '../../../utils.mjs'
import { campusLDAPIdentity, mayUseLDAPAccount } from './CampusLDAPOptions.mjs'

const LDAPAuthenticationManager = {
  async findOrCreateUser(profile, auditLog, campus = false) {
    //user is already authenticated in LDAP
    const {
      attEmail,
      attFirstName,
      attLastName,
      attName,
      attAdmin,
      valAdmin,
      updateUserDetailsOnLogin,
    } = Settings.ldap

    const campusIdentity = campus ? campusLDAPIdentity(profile) : null
    if (campus && !campusIdentity) return null
    const rawEmail = profile[attEmail]
    const email = campusIdentity?.email ??
      (Array.isArray(rawEmail) ? rawEmail[0] : rawEmail)?.toLowerCase()
    if (!email) return null
    let nameParts = ["",""]
    if ((!attFirstName || !attLastName) && attName) {
      nameParts = splitFullName(profile[attName] || "")
    }
    // A directory may hold several values for a name; use the first.
    const nameValue = value => (Array.isArray(value) ? value[0] : value) || ''
    const firstName = nameValue(profile[campus ? 'givenName' : attFirstName]) || nameParts[0]
    let lastName = nameValue(profile[campus ? 'sn' : attLastName]) || nameParts[1]
    if (!firstName && !lastName) lastName = email
    let isAdmin = false
    if( !campus && attAdmin && valAdmin ) {
      isAdmin = Array.isArray(profile[attAdmin]) ? profile[attAdmin].includes(valAdmin) :
                                                   profile[attAdmin] === valAdmin
    }
    // A campus account is found by its directory entryUUID, so a changed
    // directory email still reaches the same account.
    let user = await User.findOne(
      campusIdentity ? { campusLdapId: campusIdentity.id } : { email }
    ).exec()
    if (user && !mayUseLDAPAccount(user, campusIdentity)) return null
    // finishLogin sends them to the page about the suspension
    if (user?.suspended) return user
    // An address held by any other account, as primary or secondary email,
    // is refused until that account is reconciled with the directory.
    if (
      !user &&
      campusIdentity &&
      (await User.exists({ $or: [{ email }, { 'emails.email': email }] }))
    ) {
      // A parallel first sign-in may have made this campus account after the
      // lookup above: that one is asked to try again, not refused.
      if (await User.exists({ campusLdapId: campusIdentity.id })) {
        throw new ParallelLoginError()
      }
      return null
    }

    if (!user) {
      try {
        user = await UserCreator.promises.createNewUser(
          {
            email: email,
            first_name: firstName,
            last_name: lastName,
            isAdmin: isAdmin,
            holdingAccount: false,
            analyticsId: crypto.randomUUID(),
            ...(campusIdentity && { campusLdapId: campusIdentity.id }),
          }
        )
      } catch (error) {
        // The unique email indexes refuse a second account for an address.
        // Either a parallel first login made this campus account, or the
        // address belongs to another account under a different letter case.
        if (campusIdentity && error.code === 11000) {
          if (await User.exists({ campusLdapId: campusIdentity.id })) {
            throw new ParallelLoginError()
          }
          return null
        }
        throw error
      }
      await User.updateOne(
        { _id: user._id },
        { $set : { 'emails.0.confirmedAt' : Date.now() } }
      ).exec() //email of ldap user is confirmed
    }
    let userDetails = updateUserDetailsOnLogin ? { first_name : firstName, last_name: lastName } : {}
    if( !campus && attAdmin && valAdmin ) {
      user.isAdmin = isAdmin
      userDetails.isAdmin = isAdmin
    }
    const result = await User.updateOne(
      {
        _id: user._id,
        loginEpoch: user.loginEpoch,
        // null matches a missing or null field, as mayUseLDAPAccount does
        campusLdapId: campusIdentity?.id ?? null,
      },
      {
        $inc: { loginEpoch: 1 },
        $set: userDetails,
        $unset: { hashedPassword: "" },
      }
    ).exec()
    if (result.modifiedCount !== 1) {
      throw new ParallelLoginError()
    }
    return user
  },
}

export default {
  promises: LDAPAuthenticationManager,
}
