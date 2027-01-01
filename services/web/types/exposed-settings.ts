type TemplateLink = {
  name: string
  url: string
  trackingKey: string
  description?: string
}

export type ExposedSettings = {
  adminEmail: string
  appName: string
  cookieDomain: string
  dropboxAppName: string
  emailConfirmationDisabled: boolean
  enableSubscriptions: boolean
  gaToken?: string
  gaTokenV4?: string
  hasAffiliationsFeature: boolean
  hasLinkUrlFeature: boolean
  hasLinkedProjectFileFeature: boolean
  hasLinkedProjectOutputFileFeature: boolean
  hasSamlBeta?: boolean
  hasSamlFeature: boolean
  hotjarId?: string
  hotjarVersion?: string
  ieeeBrandId: number
  isOverleaf: boolean
  env: 'saas' | 'server-pro' | 'server-ce'
  maxEntitiesPerProject: number
  mixpanelLabsToken?: string
  projectUploadTimeout: number
  propensityId?: string
  maxUploadSize: number
  askAiUrl?: string
  askAiName?: string
  askAiManaged?: boolean
  storageQuotaEnabled?: boolean
  profilePhotoEnabled?: boolean
  handwritingEnabled?: boolean
  shareLinksCanEdit?: boolean
  methodOverride?: boolean
  trashRetentionDays?: number
  recaptchaDisabled: {
    invite: boolean
    login: boolean
    passwordReset: boolean
    register: boolean
    addEmail: boolean
  }
  recaptchaSiteKeyV3?: string
  recaptchaSiteKey?: string
  recaptchaEnterpriseSiteKey?: string
  samlInitPath?: string
  sentryAllowedOriginRegex: string
  sentryDsn?: string
  sentryEnvironment?: string
  sentryRelease?: string
  siteUrl: string
  textExtensions: string[]
  editableFilenames: string[]
  validRootDocExtensions: string[]
  fileIgnorePattern: string
  templateLinks?: TemplateLink[]
  labsEnabled: boolean
  wikiEnabled?: boolean
  templatesEnabled?: boolean
  allowPublicAccess?: boolean
  linkedInInsightsPartnerId?: string
  githubSyncEnabled: boolean
  zoteroEnabled: boolean
  // public values for "Upload from Google Drive"; unset hides the button
  googleDrivePicker?: {
    apiKey: string
    clientId: string
    // the Google Cloud project number
    appId: string
  }
  enablePandocConversions: boolean
  enablePandocImports?: boolean
  enableProjectInspection?: boolean
  enableBibEditor?: boolean
  enableSymbolRecognition?: boolean
  // names of editor tools that the server leaves out (EDITOR_TOOLS_OFF)
  editorToolsOff?: string[]
  // Word files can be imported as projects (ENABLE_WORD_IMPORT)
  wordImport?: boolean
  // false when no email transport (SMTP host or SES keys) is configured
  emailEnabled?: boolean
  // added to a name in the invite box; unset completes nothing
  inviteEmailDomains?: string[]
  // set only when PDF to LaTeX (CONVERSION_PILOT_ENABLED) or PDF to Word
  // (PDF_TO_WORD_ENABLED) is enabled
  conversionPilot?: {
    latex: boolean
    word: boolean
    maxBytes: number
    maxPages: number
  }
}
