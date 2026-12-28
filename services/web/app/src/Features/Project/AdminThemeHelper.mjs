import SessionManager from '../Authentication/SessionManager.mjs'
import UserSettingsHelper from './UserSettingsHelper.mjs'
import { User } from '../../models/User.mjs'

export async function getInitialTheme(req, res) {
  const userId = SessionManager.getLoggedInUserId(req.session)
  const user = await User.findById(userId, 'ace signUpDate')
  if (!user) return 'system'
  const userSettings = await UserSettingsHelper.buildUserSettings(req, res, user)
  return UserSettingsHelper.getInitialTheme(userSettings.overallTheme)
}
