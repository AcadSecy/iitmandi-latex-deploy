const Path = require('node:path')
const { merge } = require('@overleaf/settings/merge')
const {
  DEFAULT_TEXT_EXTENSIONS,
  DEFAULT_EDITABLE_FILENAMES,
} = require('overleaf-editor-core/lib/text_file_defaults')

let defaultFeatures, siteUrl

// Make time interval config easier.
const seconds = 1000
const minutes = 60 * seconds

// These credentials are used for authenticating api requests
// between services that may need to go over public channels
const httpAuthUser = process.env.WEB_API_USER
const httpAuthPass = process.env.WEB_API_PASSWORD
const httpAuthUsers = {}
if (httpAuthUser && httpAuthPass) {
  httpAuthUsers[httpAuthUser] = httpAuthPass
}

const intFromEnv = function (name, defaultValue) {
  if (
    [null, undefined].includes(defaultValue) ||
    typeof defaultValue !== 'number'
  ) {
    throw new Error(
      `Bad default integer value for setting: ${name}, ${defaultValue}`
    )
  }
  return parseInt(process.env[name], 10) || defaultValue
}

const parseTextExtensions = function (extensions) {
  if (extensions) {
    return extensions.split(',').map(ext => ext.trim())
  } else {
    return []
  }
}

const httpPermissionsPolicy = {
  blocked: [
    'accelerometer',
    'attribution-reporting',
    'browsing-topics',
    'camera',
    'display-capture',
    'encrypted-media',
    'gamepad',
    'geolocation',
    'gyroscope',
    'hid',
    'identity-credentials-get',
    'idle-detection',
    'local-fonts',
    'magnetometer',
    'midi',
    'otp-credentials',
    'picture-in-picture',
    'screen-wake-lock',
    'serial',
    'storage-access',
    'usb',
    'window-management',
    'xr-spatial-tracking',
  ],
  allowed: {
    autoplay: 'self "https://videos.ctfassets.net"',
    fullscreen: 'self',
    'on-device-speech-recognition': 'self',
    // required for Apple Pay / Google Pay
    payment: 'self "https://js.stripe.com"',
  },
}

const safeCompilers = ['xelatex', 'pdflatex', 'latex', 'lualatex']

module.exports = {
  env: 'server-ce',

  limits: {
    httpGlobalAgentMaxSockets: 300,
    httpsGlobalAgentMaxSockets: 300,
  },

  allowAnonymousReadAndWriteSharing:
    process.env.OVERLEAF_ALLOW_ANONYMOUS_READ_AND_WRITE_SHARING === 'true',

  // Databases
  // ---------
  mongo: {
    options: {
      appname: 'web',
      maxPoolSize: parseInt(process.env.MONGO_POOL_SIZE, 10) || 100,
      serverSelectionTimeoutMS:
        parseInt(process.env.MONGO_SERVER_SELECTION_TIMEOUT, 10) || 60000,
      // Setting socketTimeoutMS to 0 means no timeout
      socketTimeoutMS: parseInt(
        process.env.MONGO_SOCKET_TIMEOUT ?? '60000',
        10
      ),
      monitorCommands: true,
    },
    url:
      process.env.MONGO_CONNECTION_STRING ||
      process.env.MONGO_URL ||
      `mongodb://${process.env.MONGO_HOST || '127.0.0.1'}/sharelatex`,
    hasSecondaries: process.env.MONGO_HAS_SECONDARIES === 'true',
    auxUrl: process.env.MONGO_AUX_CONNECTION_STRING,
  },

  redis: {
    web: {
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: process.env.REDIS_PORT || '6379',
      password: process.env.REDIS_PASSWORD || '',
      db: process.env.REDIS_DB,
      maxRetriesPerRequest: parseInt(
        process.env.REDIS_MAX_RETRIES_PER_REQUEST || '20'
      ),
    },

    // websessions:
    // 	cluster: [
    // 		{host: '127.0.0.1', port: 7000}
    // 		{host: '127.0.0.1', port: 7001}
    // 		{host: '127.0.0.1', port: 7002}
    // 		{host: '127.0.0.1', port: 7003}
    // 		{host: '127.0.0.1', port: 7004}
    // 		{host: '127.0.0.1', port: 7005}
    // 	]

    // ratelimiter:
    // 	cluster: [
    // 		{host: '127.0.0.1', port: 7000}
    // 		{host: '127.0.0.1', port: 7001}
    // 		{host: '127.0.0.1', port: 7002}
    // 		{host: '127.0.0.1', port: 7003}
    // 		{host: '127.0.0.1', port: 7004}
    // 		{host: '127.0.0.1', port: 7005}
    // 	]

    // cooldown:
    // 	cluster: [
    // 		{host: '127.0.0.1', port: 7000}
    // 		{host: '127.0.0.1', port: 7001}
    // 		{host: '127.0.0.1', port: 7002}
    // 		{host: '127.0.0.1', port: 7003}
    // 		{host: '127.0.0.1', port: 7004}
    // 		{host: '127.0.0.1', port: 7005}
    // 	]

    api: {
      host: process.env.REDIS_HOST || '127.0.0.1',
      port: process.env.REDIS_PORT || '6379',
      password: process.env.REDIS_PASSWORD || '',
      maxRetriesPerRequest: parseInt(
        process.env.REDIS_MAX_RETRIES_PER_REQUEST || '20'
      ),
    },
  },

  // Service locations
  // -----------------

  // Configure which ports to run each service on. Generally you
  // can leave these as they are unless you have some other services
  // running which conflict, or want to run the web process on port 80.
  internal: {
    web: {
      port: process.env.WEB_PORT || 3000,
      host: process.env.LISTEN_ADDRESS || '127.0.0.1',
    },
  },

  // Tell each service where to find the other services. If everything
  // is running locally then this is easy, but they exist as separate config
  // options incase you want to run some services on remote hosts.
  apis: {
    web: {
      url: `http://${
        process.env.WEB_API_HOST || process.env.WEB_HOST || '127.0.0.1'
      }:${process.env.WEB_API_PORT || process.env.WEB_PORT || 3000}`,
      user: httpAuthUser,
      pass: httpAuthPass,
    },
    documentupdater: {
      url: `http://${
        process.env.DOCUPDATER_HOST ||
        process.env.DOCUMENT_UPDATER_HOST ||
        '127.0.0.1'
      }:3003`,
    },
    geoIpLookup: {
      cacheSize: intFromEnv('GEO_IP_LOOKUP_CACHE_SIZE', 10_000),
    },
    docstore: {
      url: `http://${process.env.DOCSTORE_HOST || '127.0.0.1'}:3016`,
      pubUrl: `http://${process.env.DOCSTORE_HOST || '127.0.0.1'}:3016`,
    },
    chat: {
      internal_url: `http://${process.env.CHAT_HOST || '127.0.0.1'}:3010`,
    },
    filestore: {
      url: `http://${process.env.FILESTORE_HOST || '127.0.0.1'}:3009`,
    },
    clsi: {
      url: `http://${process.env.CLSI_HOST || '127.0.0.1'}:3013`,
      downloadHost:
        process.env.CLSI_LB_IP || process.env.CLSI_LB_HOST
          ? `http://${process.env.CLSI_LB_IP || process.env.CLSI_LB_HOST}:80`
          : `http://${process.env.DOWNLOAD_HOST || '127.0.0.1'}:8080`,
      backendGroupName: undefined,
      submissionCompileBackendClass:
        process.env.CLSI_SUBMISSION_COMPILE_BACKEND_CLASS || 'free',
      standardCompileBackendClass:
        process.env.CLSI_STANDARD_COMPILE_BACKEND_CLASS || 'free',
      priorityCompileBackendClass:
        process.env.CLSI_PRIORITY_COMPILE_BACKEND_CLASS || 'premium',
    },
    clsiCache: {
      instances: JSON.parse(process.env.CLSI_CACHE_INSTANCES || '[]'),
    },
    project_history: {
      sendProjectStructureOps: true,
      url: `http://${process.env.PROJECT_HISTORY_HOST || '127.0.0.1'}:3054`,
    },
    historyBackupDeletion: {
      enabled: false,
      url: `http://${process.env.HISTORY_BACKUP_DELETION_HOST || '127.0.0.1'}:3101`,
      user: process.env.HISTORY_BACKUP_DELETION_USER || 'staging',
      pass: process.env.HISTORY_BACKUP_DELETION_PASS,
    },
    realTime: {
      url: `http://${process.env.REALTIME_HOST || '127.0.0.1'}:3026`,
    },
    linkedUrlProxy: {
      url: `http://${process.env.LINKED_URL_PROXY_HOST || '127.0.0.1'}:3066`,
    },
    notifications: {
      url: `http://${process.env.NOTIFICATIONS_HOST || '127.0.0.1'}:3042`,
    },
    webpack: {
      url: `http://${process.env.WEBPACK_HOST || '127.0.0.1'}:3808`,
    },
    wiki: {
      url: process.env.WIKI_URL || 'https://learnwiki.overleaf.com',
      maxCacheAge: parseInt(process.env.WIKI_MAX_CACHE_AGE || 5 * minutes, 10),
    },

    haveIBeenPwned: {
      enabled: process.env.HAVE_I_BEEN_PWNED_ENABLED === 'true',
      url:
        process.env.HAVE_I_BEEN_PWNED_URL || 'https://api.pwnedpasswords.com',
      timeout: parseInt(process.env.HAVE_I_BEEN_PWNED_TIMEOUT, 10) || 5 * 1000,
    },
    v1_history: {
      url:
        process.env.V1_HISTORY_URL ||
        `http://${process.env.V1_HISTORY_HOST || '127.0.0.1'}:${
          process.env.V1_HISTORY_PORT || '3100'
        }/api`,
      urlForGitBridge: process.env.V1_HISTORY_URL_FOR_GIT_BRIDGE,
      user: process.env.V1_HISTORY_USER || 'staging',
      pass:
        process.env.V1_HISTORY_PASS ||
        process.env.V1_HISTORY_PASSWORD ||
        'password',

      buckets: {
        globalBlobs: process.env.OVERLEAF_EDITOR_BLOBS_BUCKET,
        projectBlobs: process.env.OVERLEAF_EDITOR_PROJECT_BLOBS_BUCKET,
      },
    },

    // For legacy reasons, we need to populate the below objects.
    v1: {},
    recurly: {},
  },

  // Defines which features are allowed in the
  // Permissions-Policy HTTP header
  httpPermissions: httpPermissionsPolicy,
  useHttpPermissionsPolicy: true,

  jwt: {
    key: process.env.OT_JWT_AUTH_KEY,
    algorithm: process.env.OT_JWT_AUTH_ALG || 'HS256',
  },

  devToolbar: {
    enabled: false,
  },

  splitTests: [],
  splitTest: {
    enableSplitTestCalculator:
      process.env.ENABLE_SPLIT_TEST_CALCULATOR === 'true',
  },

  // Where your instance of Overleaf Community Edition/Server Pro can be found publicly. Used in emails
  // that are sent out, generated links, etc.
  siteUrl: (siteUrl = process.env.PUBLIC_URL || 'http://127.0.0.1:3000'),

  isCodeSpace: process.env.IS_CODE_SPACE === 'true',
  isDevEnv: process.env.NODE_ENV === 'development',
  isCI: process.env.NODE_ENV === 'test',

  lockManager: {
    lockTestInterval: intFromEnv('LOCK_MANAGER_LOCK_TEST_INTERVAL', 50),
    maxTestInterval: intFromEnv('LOCK_MANAGER_MAX_TEST_INTERVAL', 1000),
    maxLockWaitTime: intFromEnv('LOCK_MANAGER_MAX_LOCK_WAIT_TIME', 10000),
    redisLockExpiry: intFromEnv('LOCK_MANAGER_REDIS_LOCK_EXPIRY', 30),
    slowExecutionThreshold: intFromEnv(
      'LOCK_MANAGER_SLOW_EXECUTION_THRESHOLD',
      5000
    ),
  },

  // Optional separate location for websocket connections, if unset defaults to siteUrl.
  wsUrl: process.env.WEBSOCKET_URL,
  wsUrlV2: process.env.WEBSOCKET_URL_V2,
  wsUrlBeta: process.env.WEBSOCKET_URL_BETA,

  wsUrlV2Percentage: parseInt(
    process.env.WEBSOCKET_URL_V2_PERCENTAGE || '0',
    10
  ),
  wsRetryHandshake: parseInt(process.env.WEBSOCKET_RETRY_HANDSHAKE || '5', 10),

  // cookie domain
  // use full domain for cookies to only be accessible from that domain,
  // replace subdomain with dot to have them accessible on all subdomains
  cookieDomain: process.env.COOKIE_DOMAIN,
  cookieName: process.env.COOKIE_NAME || 'overleaf.sid',
  cookieRollingSession: true,

  // this is only used if cookies are used for clsi backend
  // clsiCookieKey: "clsiserver"

  robotsNoindex: process.env.ROBOTS_NOINDEX === 'true' || false,

  maxEntitiesPerProject: parseInt(
    process.env.MAX_ENTITIES_PER_PROJECT || '2000',
    10
  ),

  projectUploadTimeout: parseInt(
    process.env.PROJECT_UPLOAD_TIMEOUT || '120000',
    10
  ),
  maxUploadSize: process.env.MAX_UPLOAD_SIZE
    ? parseInt(process.env.MAX_UPLOAD_SIZE, 10) * 1024 * 1024
    : 50 * 1024 * 1024, // 50 MB
  multerOptions: {
    preservePath: process.env.MULTER_PRESERVE_PATH,
  },

  notifyOnSystemMessageChanges:
    process.env.NOTIFY_ON_SYSTEM_MESSAGE_CHANGES === 'true',

  // start failing the health check if active handles exceeds this limit
  maxActiveHandles: process.env.MAX_ACTIVE_HANDLES
    ? parseInt(process.env.MAX_ACTIVE_HANDLES, 10)
    : undefined,

  // Security
  // --------
  security: {
    sessionSecret: process.env.SESSION_SECRET,
    sessionSecretUpcoming: process.env.SESSION_SECRET_UPCOMING,
    sessionSecretFallback: process.env.SESSION_SECRET_FALLBACK,
    bcryptRounds: parseInt(process.env.BCRYPT_ROUNDS, 10) || 12,
  }, // number of rounds used to hash user passwords (raised to power 2)

  adminUrl: process.env.ADMIN_URL,
  adminOnlyLogin: process.env.ADMIN_ONLY_LOGIN === 'true',
  adminPrivilegeAvailable: process.env.ADMIN_PRIVILEGE_AVAILABLE === 'true',
  adminRolesEnabled: false,
  blockCrossOriginRequests: process.env.BLOCK_CROSS_ORIGIN_REQUESTS === 'true',
  allowedOrigins: (process.env.ALLOWED_ORIGINS || siteUrl).split(','),

  httpAuthUsers,

  // Default features
  // ----------------
  //
  // You can select the features that are enabled by default for new
  // new users.
  defaultFeatures: (defaultFeatures = {
    collaborators: -1,
    dropbox: true,
    github: true,
    gitBridge: true,
    versioning: true,
    compileTimeout: 180,
    compileGroup: 'standard',
    references: true,
    trackChanges: true,
    offlineMode: false,
  }),

  // featuresEpoch: 'YYYY-MM-DD',

  personalAccessTokens: {
    expiry: {
      warningWindowDays: intFromEnv(
        'PERSONAL_ACCESS_TOKEN_WARNING_WINDOW_DAYS',
        2
      ),
    },
  },

  features: {
    personal: defaultFeatures,
  },

  aiFeatures: {
    freeQuota: 'free',
    standardQuota: 'standard',
    basicQuota: 'basic',
    unlimitedQuota: 'unlimited',
  },

  quotaGrants: {
    ai: {
      free: 0,
      basic: 0,
      standard: 0,
      unlimited: 0,
    },
  },

  groupPlanModalOptions: {
    plan_codes: [],
    currencies: [],
    sizes: [],
    usages: [],
  },
  plans: [
    {
      planCode: 'personal',
      name: 'Personal',
      price_in_cents: 0,
      features: defaultFeatures,
    },
  ],

  disableChat: process.env.OVERLEAF_DISABLE_CHAT === 'true',
  disableLinkSharing: process.env.OVERLEAF_DISABLE_LINK_SHARING === 'true',
  // false: share links only let people view, and the owner gives edit access
  // to people by name. An edit link already sent then gives view access.
  shareLinksCanEdit: process.env.SHARE_LINKS_CAN_EDIT !== 'false',
  // true: the browser sends PUT and DELETE as POST with `_method`, for a proxy
  // that refuses those methods (the Institute proxy, see deploy/server/README.md)
  methodOverride: process.env.METHOD_OVERRIDE === 'true',
  safeCompilers,
  defaultLatexCompiler: safeCompilers.includes(
    process.env.DEFAULT_LATEX_COMPILER
  )
    ? process.env.DEFAULT_LATEX_COMPILER
    : 'pdflatex',
  enableSubscriptions: false,
  restrictedCountries: [],
  enableOnboardingEmails: process.env.ENABLE_ONBOARDING_EMAILS === 'true',

  enabledLinkedFileTypes: (process.env.ENABLED_LINKED_FILE_TYPES || '').split(
    ','
  ),

  // i18n
  // ------
  //
  i18n: {
    checkForHTMLInVars: process.env.I18N_CHECK_FOR_HTML_IN_VARS === 'true',
    escapeHTMLInVars: process.env.I18N_ESCAPE_HTML_IN_VARS === 'true',
    subdomainLang: {
      www: { lngCode: 'en', url: siteUrl },
    },
    defaultLng: 'en',
  },

  // Spelling languages
  // dic = available in client
  // server: false = not available on server
  // ------------------
  languages: [
    { code: 'en', name: 'English' },
    { code: 'en_US', dic: 'en_US', name: 'English (American)' },
    { code: 'en_GB', dic: 'en_GB', name: 'English (British)' },
    { code: 'en_CA', dic: 'en_CA', name: 'English (Canadian)' },
    {
      code: 'en_AU',
      dic: 'en_AU',
      name: 'English (Australian)',
      server: false,
    },
    {
      code: 'en_ZA',
      dic: 'en_ZA',
      name: 'English (South African)',
      server: false,
    },
    { code: 'af', dic: 'af_ZA', name: 'Afrikaans' },
    { code: 'an', dic: 'an_ES', name: 'Aragonese', server: false },
    { code: 'ar', dic: 'ar', name: 'Arabic' },
    { code: 'be_BY', dic: 'be_BY', name: 'Belarusian', server: false },
    { code: 'eu', dic: 'eu', name: 'Basque' },
    { code: 'bn_BD', dic: 'bn_BD', name: 'Bengali', server: false },
    { code: 'bs_BA', dic: 'bs_BA', name: 'Bosnian', server: false },
    { code: 'br', dic: 'br_FR', name: 'Breton' },
    { code: 'bg', dic: 'bg_BG', name: 'Bulgarian' },
    { code: 'ca', dic: 'ca', name: 'Catalan' },
    { code: 'hr', dic: 'hr_HR', name: 'Croatian' },
    { code: 'cs', dic: 'cs_CZ', name: 'Czech' },
    { code: 'da', dic: 'da_DK', name: 'Danish' },
    { code: 'nl', dic: 'nl', name: 'Dutch' },
    { code: 'dz', dic: 'dz', name: 'Dzongkha', server: false },
    { code: 'eo', dic: 'eo', name: 'Esperanto' },
    { code: 'et', dic: 'et_EE', name: 'Estonian' },
    { code: 'fo', dic: 'fo', name: 'Faroese' },
    { code: 'fr', dic: 'fr', name: 'French' },
    { code: 'gl', dic: 'gl_ES', name: 'Galician' },
    { code: 'de', dic: 'de_DE', name: 'German' },
    { code: 'de_AT', dic: 'de_AT', name: 'German (Austria)', server: false },
    {
      code: 'de_CH',
      dic: 'de_CH',
      name: 'German (Switzerland)',
      server: false,
    },
    { code: 'el', dic: 'el_GR', name: 'Greek' },
    { code: 'gug_PY', dic: 'gug_PY', name: 'Guarani', server: false },
    { code: 'gu_IN', dic: 'gu_IN', name: 'Gujarati', server: false },
    { code: 'he_IL', dic: 'he_IL', name: 'Hebrew', server: false },
    { code: 'hi_IN', dic: 'hi_IN', name: 'Hindi', server: false },
    { code: 'hu_HU', dic: 'hu_HU', name: 'Hungarian', server: false },
    { code: 'is_IS', dic: 'is_IS', name: 'Icelandic', server: false },
    { code: 'id', dic: 'id_ID', name: 'Indonesian' },
    { code: 'ga', dic: 'ga_IE', name: 'Irish' },
    { code: 'it', dic: 'it_IT', name: 'Italian' },
    { code: 'kk', dic: 'kk_KZ', name: 'Kazakh' },
    { code: 'ko', dic: 'ko', name: 'Korean', server: false },
    { code: 'ku', name: 'Kurdish' },
    { code: 'kmr', dic: 'kmr_Latn', name: 'Kurmanji', server: false },
    { code: 'lv', dic: 'lv_LV', name: 'Latvian' },
    { code: 'lt', dic: 'lt_LT', name: 'Lithuanian' },
    { code: 'lo_LA', dic: 'lo_LA', name: 'Laotian', server: false },
    { code: 'ml_IN', dic: 'ml_IN', name: 'Malayalam', server: false },
    { code: 'mn_MN', dic: 'mn_MN', name: 'Mongolian', server: false },
    { code: 'nr', name: 'Ndebele' },
    { code: 'ne_NP', dic: 'ne_NP', name: 'Nepali', server: false },
    { code: 'ns', name: 'Northern Sotho' },
    { code: 'no', name: 'Norwegian' },
    { code: 'nb_NO', dic: 'nb_NO', name: 'Norwegian (Bokmål)', server: false },
    { code: 'nn_NO', dic: 'nn_NO', name: 'Norwegian (Nynorsk)', server: false },
    { code: 'oc_FR', dic: 'oc_FR', name: 'Occitan', server: false },
    { code: 'fa', dic: 'fa_IR', name: 'Persian' },
    { code: 'pl', dic: 'pl_PL', name: 'Polish' },
    { code: 'pt_BR', dic: 'pt_BR', name: 'Portuguese (Brazilian)' },
    {
      code: 'pt_PT',
      dic: 'pt_PT',
      name: 'Portuguese (European)',
    },
    { code: 'pa', name: 'Punjabi' },
    { code: 'ro', dic: 'ro_RO', name: 'Romanian' },
    { code: 'ru', dic: 'ru_RU', name: 'Russian' },
    { code: 'gd_GB', dic: 'gd_GB', name: 'Scottish Gaelic', server: false },
    { code: 'sr_RS', dic: 'sr_RS', name: 'Serbian', server: false },
    { code: 'si_LK', dic: 'si_LK', name: 'Sinhala', server: false },
    { code: 'sk', dic: 'sk_SK', name: 'Slovak' },
    { code: 'sl', dic: 'sl_SI', name: 'Slovenian' },
    { code: 'st', name: 'Southern Sotho' },
    { code: 'es', dic: 'es_ES', name: 'Spanish' },
    { code: 'sw_TZ', dic: 'sw_TZ', name: 'Swahili', server: false },
    { code: 'sv', dic: 'sv_SE', name: 'Swedish' },
    { code: 'tl', dic: 'tl', name: 'Tagalog' },
    { code: 'te_IN', dic: 'te_IN', name: 'Telugu', server: false },
    { code: 'th_TH', dic: 'th_TH', name: 'Thai', server: false },
    { code: 'bo', dic: 'bo', name: 'Tibetan', server: false },
    { code: 'ts', name: 'Tsonga' },
    { code: 'tn', name: 'Tswana' },
    { code: 'tr_TR', dic: 'tr_TR', name: 'Turkish', server: false },
    { code: 'uk_UA', dic: 'uk_UA', name: 'Ukrainian', server: false },
    { code: 'hsb', name: 'Upper Sorbian' },
    { code: 'uz_UZ', dic: 'uz_UZ', name: 'Uzbek', server: false },
    { code: 'vi_VN', dic: 'vi_VN', name: 'Vietnamese', server: false },
    { code: 'cy', name: 'Welsh' },
    { code: 'xh', name: 'Xhosa' },
  ],

  translatedLanguages: {
    cs: 'Čeština',
    da: 'Dansk',
    de: 'Deutsch',
    en: 'English',
    es: 'Español',
    fi: 'Suomi',
    fr: 'Français',
    it: 'Italiano',
    ja: '日本語',
    ko: '한국어',
    nl: 'Nederlands',
    no: 'Norsk',
    pl: 'Polski',
    pt: 'Português',
    ru: 'Русский',
    sv: 'Svenska',
    tr: 'Türkçe',
    'zh-CN': '简体中文',
  },

  maxDictionarySize: 1024 * 1024, // 1 MB

  // Password Settings
  // -----------
  // These restrict the passwords users can use when registering
  // opts are from http://antelle.github.io/passfield
  passwordStrengthOptions: {
    length: {
      min: 8,
      // Bcrypt does not support longer passwords than that.
      max: 72,
    },
  },

  elevateAccountSecurityAfterFailedLogin:
    parseInt(process.env.ELEVATED_ACCOUNT_SECURITY_AFTER_FAILED_LOGIN_MS, 10) ||
    24 * 60 * 60 * 1000,

  deviceHistory: {
    cookieName: process.env.DEVICE_HISTORY_COOKIE_NAME || 'deviceHistory',
    entryExpiry:
      parseInt(process.env.DEVICE_HISTORY_ENTRY_EXPIRY_MS, 10) ||
      90 * 24 * 60 * 60 * 1000,
    maxEntries: parseInt(process.env.DEVICE_HISTORY_MAX_ENTRIES, 10) || 10,
    secret: process.env.DEVICE_HISTORY_SECRET,
  },

  // Email support
  // -------------
  //
  //	Overleaf uses nodemailer (http://www.nodemailer.com/) to send transactional emails.
  //	To see the range of transport and options they support, see http://www.nodemailer.com/docs/transports
  // email:
  //	fromAddress: ""
  //	replyTo: ""
  //	lifecycle: false
  // # Example transport and parameter settings for Amazon SES
  //	transport: "SES"
  //	parameters:
  //		AWSAccessKeyID: ""
  //		AWSSecretKey: ""

  // For legacy reasons, we need to populate this object.
  sentry: {},

  // Production Settings
  // -------------------
  debugPugTemplates: process.env.DEBUG_PUG_TEMPLATES === 'true',
  precompilePugTemplatesAtBootTime: process.env
    .PRECOMPILE_PUG_TEMPLATES_AT_BOOT_TIME
    ? process.env.PRECOMPILE_PUG_TEMPLATES_AT_BOOT_TIME === 'true'
    : process.env.NODE_ENV === 'production',

  // Should javascript assets be served minified or not.
  useMinifiedJs: process.env.MINIFIED_JS === 'true' || false,

  // Should static assets be sent with a header to tell the browser to cache
  // them.
  cacheStaticAssets: false,

  // If you are running Overleaf over https, set this to true to send the
  // cookie with a secure flag (recommended).
  secureCookie: false,

  // 'SameSite' cookie setting. Can be set to 'lax', 'none' or 'strict'
  // 'lax' is recommended, as 'strict' will prevent people linking to projects
  // https://tools.ietf.org/html/draft-ietf-httpbis-rfc6265bis-03#section-4.1.2.7
  sameSiteCookie: 'lax',

  // If you are running Overleaf behind a proxy (like Apache, Nginx, etc)
  // then set this to true to allow it to correctly detect the forwarded IP
  // address and http/https protocol information.
  behindProxy: true,
  trustedProxyIps: process.env.TRUSTED_PROXY_IPS || 'loopback',

  // Delay before closing the http server upon receiving a SIGTERM process signal.
  gracefulShutdownDelayInMs:
    parseInt(process.env.GRACEFUL_SHUTDOWN_DELAY_SECONDS ?? '5', 10) * seconds,

  maxReconnectGracefullyIntervalMs: parseInt(
    process.env.MAX_RECONNECT_GRACEFULLY_INTERVAL_MS ?? '30000',
    10
  ),

  // Expose the hostname in the `X-Served-By` response header
  exposeHostname: process.env.EXPOSE_HOSTNAME === 'true',

  // Cookie max age (in milliseconds). Set to false for a browser session.
  cookieSessionLength: 5 * 24 * 60 * 60 * 1000, // 5 days

  // When true, only allow invites to be sent to email addresses that
  // already have user accounts
  restrictInvitesToExistingAccounts: false,

  // Should we allow access to any page without logging in? This includes
  // public projects, /learn, /templates, about pages, etc.
  allowPublicAccess: process.env.OVERLEAF_ALLOW_PUBLIC_ACCESS === 'true',

  // editor should be open by default
  editorIsOpen: process.env.EDITOR_OPEN !== 'false',

  // site should be open by default
  siteIsOpen: process.env.SITE_OPEN !== 'false',
  // status file for closing/opening the site at run-time, polled every 5s
  siteMaintenanceFile: process.env.SITE_MAINTENANCE_FILE,

  // Use a single compile directory for all users in a project
  // (otherwise each user has their own directory)
  // disablePerUserCompiles: true

  // Domain the client (pdfjs) should download the compiled pdf from
  pdfDownloadDomain: process.env.COMPILES_USER_CONTENT_DOMAIN, // "http://clsi-lb:3014"

  // By default turn on feature flag, can be overridden per request.
  enablePdfCaching: process.env.ENABLE_PDF_CACHING === 'true',

  // Maximum size of text documents in the real-time editing system.
  max_doc_length: 2 * 1024 * 1024, // 2mb

  primary_email_check_expiration: 1000 * 60 * 60 * 24 * 90, // 90 days

  userHardDeletionDelay:
    parseInt(process.env.OVERLEAF_USER_HARD_DELETION_DELAY, 10) ||
    1000 * 60 * 60 * 24 * 90, // 90 days
  projectHardDeletionDelay:
    parseInt(process.env.OVERLEAF_PROJECT_HARD_DELETION_DELAY, 10) ||
    1000 * 60 * 60 * 24 * 90, // 90 days

  // Maximum Delay before sending comment mention notifications
  notificationMaxDelay:
    parseInt(process.env.COMMENT_MENTION_DELAY_MS) || 30 * 60 * 1000, // 30 minutes

  // Comment mention notifications will wait at least this long before being sent
  notificationMinDelay:
    parseInt(process.env.COMMENT_MENTION_DELAY_MS) || 10 * 60 * 1000, // 10 minutes

  // Maximum JSON size in HTTP requests
  // We should be able to process twice the max doc length, to allow for
  //   - the doc content
  //   - text ranges spanning the whole doc
  //
  // There's also overhead required for the JSON encoding and the UTF-8
  // encoding, theoretically up to 6 times the max doc length (e.g. a document
  // entirely filled with "\u0011" characters). On the other hand, we don't want
  // to block the event loop with JSON parsing, so we try to find a practical
  // compromise.
  max_json_request_size:
    parseInt(process.env.MAX_JSON_REQUEST_SIZE) || 12 * 1024 * 1024, // 12 MB

  // Internal configs
  // ----------------
  path: {
    // If we ever need to write something to disk (e.g. incoming requests
    // that need processing but may be too big for memory, then write
    // them to disk here).
    dumpFolder: Path.resolve(__dirname, '../data/dumpFolder'),
    uploadFolder: Path.resolve(__dirname, '../data/uploads'),
  },

  // Automatic Snapshots
  // -------------------
  automaticSnapshots: {
    // How long should we wait after the user last edited to
    // take a snapshot?
    waitTimeAfterLastEdit: 5 * minutes,
    // Even if edits are still taking place, this is maximum
    // time to wait before taking another snapshot.
    maxTimeBetweenSnapshots: 30 * minutes,
  },

  // Smoke test
  // ----------
  // Provide log in credentials and a project to be able to run
  // some basic smoke tests to check the core functionality.
  //
  smokeTest: {
    userId: process.env.SMOKE_TEST_USER_ID,
  },

  appName: process.env.APP_NAME || 'IIT Mandi LaTeX',

  // Where users can get the source code of this deployment. The AGPL-3.0
  // requires offering the source of a modified version to everyone who uses it
  // over a network; the footer links here. /source (modules/source-code) serves
  // the archive that the image build packs into sourceArchiveDir.
  sourceCodeUrl: process.env.SOURCE_CODE_URL || '/source',
  sourceArchiveDir: process.env.SOURCE_ARCHIVE_DIR || '/overleaf/source',

  adminEmail: process.env.ADMIN_EMAIL || 'placeholder@example.com',
  adminDomains: process.env.ADMIN_DOMAINS
    ? JSON.parse(process.env.ADMIN_DOMAINS)
    : undefined,

  nav: {
    // When set, the navbar shows this text instead of the wordmark logo.
    title: process.env.NAV_TITLE,

    hide_powered_by: process.env.NAV_HIDE_POWERED_BY === 'true',
    left_footer: [],

    right_footer: [],

    showSubscriptionLink: false,

    header_extras: [],
  },
  // Example:
  //   header_extras: [{text: "Some Page", url: "http://example.com/some/page", class: "subdued"}]

  recaptcha: {
    endpoint:
      process.env.RECAPTCHA_ENDPOINT ||
      'https://www.google.com/recaptcha/api/siteverify',
    trustedUsers: (process.env.CAPTCHA_TRUSTED_USERS || '')
      .split(',')
      .map(x => x.trim())
      .filter(x => x !== ''),
    trustedUsersRegex: process.env.CAPTCHA_TRUSTED_USERS_REGEX
      ? // Enforce matching of the entire input.
        new RegExp(`^${process.env.CAPTCHA_TRUSTED_USERS_REGEX}$`)
      : null,
    disabled: {
      invite: true,
      login: true,
      passwordReset: true,
      register: true,
      addEmail: true,
    },
  },

  customisation: {},

  redirects: {
    '/templates/index': '/templates/',
  },

  enablePugCache: process.env.ENABLE_PUG_CACHE === 'true',
  reloadModuleViewsOnEachRequest:
    process.env.ENABLE_PUG_CACHE !== 'true' &&
    process.env.NODE_ENV === 'development',

  rateLimit: {
    subnetRateLimiterDisabled:
      process.env.SUBNET_RATE_LIMITER_DISABLED === 'true',
    autoCompile: {
      everyone: process.env.RATE_LIMIT_AUTO_COMPILE_EVERYONE || 100,
      standard: process.env.RATE_LIMIT_AUTO_COMPILE_STANDARD || 25,
    },
    login: {
      ip: { points: 20, subnetPoints: 200, duration: 60 },
      email: { points: 10, duration: 120 },
      byEmail: process.env.OVERLEAF_LOGIN_RATE_LIMIT_BY_EMAIL === 'true',
    },
  },

  // First-come-first-served compile queue: at most `slots` compiles run at
  // once and the rest wait for a free slot. 0 slots disables the queue.
  // Keep maxWait plus the compile timeout below nginx's proxy_read_timeout.
  // With turnMs, a compile that has run that long while others wait is paused
  // and resumes when a slot is free (0 never pauses). At most maxPaused
  // compiles are paused at once (default: slots), and pausing never makes a
  // request take longer than maxRequestMs, which must stay below
  // proxy_read_timeout.
  compileQueue: {
    slots: intFromEnv('COMPILE_QUEUE_SLOTS', 0),
    maxWaitMs: intFromEnv('COMPILE_QUEUE_MAX_WAIT_SECONDS', 300) * 1000,
    turnMs: intFromEnv('COMPILE_QUEUE_TURN_SECONDS', 0) * 1000,
    maxPaused: intFromEnv('COMPILE_QUEUE_MAX_PAUSED', 0),
    maxRequestMs: intFromEnv('COMPILE_QUEUE_MAX_REQUEST_SECONDS', 540) * 1000,
  },

  // At most `limit` users can have the editor open at once; the others wait in
  // a first-come-first-served queue (modules/editor-waiting-room). With
  // maxLimit above it, up to maxLimit get in while the server has CPU and
  // memory to spare. A place is given up after `idleMinutes` without
  // activity. A limit of 0 turns this off.
  editorPlaces: {
    limit: intFromEnv('EDITOR_SESSION_LIMIT', 0),
    maxLimit: intFromEnv('EDITOR_SESSION_MAX', 0),
    idleMinutes: intFromEnv('EDITOR_SESSION_IDLE_MINUTES', 30),
  },

  // Storage each user may fill with the projects they own
  // (modules/storage-quota). Admins can change it per user with
  // modules/storage-quota/scripts/set-storage-quota.mjs. 0 turns quotas off.
  // With maxMB above defaultMB, storage is flexible: users may go past their
  // quota, up to maxMB, while the disk at diskPath has more than
  // diskReservePercent free. When it has less, only users under their quota
  // can add files.
  storageQuota: {
    defaultMB: intFromEnv('STORAGE_QUOTA_MB', 0),
    maxMB: intFromEnv('STORAGE_MAX_MB', 0),
    diskPath: process.env.STORAGE_DISK_PATH || '/var/lib/overleaf/data',
    diskReservePercent: intFromEnv('STORAGE_DISK_RESERVE_PERCENT', 15),
  },

  // How long things are kept (modules/retention, run daily by cron): projects
  // in their owner's trash are deleted after trashDays, and account and
  // project audit logs (logins, sharing, IP addresses) after auditLogDays.
  // 0 keeps them for ever.
  retention: {
    trashDays: intFromEnv('TRASH_RETENTION_DAYS', 0),
    auditLogDays: intFromEnv('AUDIT_LOG_RETENTION_DAYS', 0),
  },

  // The Institute logo. New blank projects and the example project include
  // it, and "Insert > IIT Mandi logo" adds it to any project
  // (modules/iitmandi-logo). It is an 800-pixel copy of the official logo,
  // sharp in print up to about 6 cm wide.
  institutionLogo: {
    path: Path.resolve(
      __dirname,
      '../modules/iitmandi-logo/assets/iitmandi-logo.jpg'
    ),
    fileName: 'iitmandi-logo.jpg',
  },

  // Handwriting-to-LaTeX pilot (modules/handwriting-input). Off by default.
  // The reader runs in the app container (server-ce/runit/handwriting-overleaf);
  // HANDWRITING_RECOGNIZER_URL points the panel at another one instead.
  handwriting: {
    enabled: process.env.HANDWRITING_ENABLED === 'true',
    recognizerUrl:
      process.env.HANDWRITING_RECOGNIZER_URL || 'http://127.0.0.1:3067/',
  },

  // "Upload from Google Drive" in the upload dialogs. These values are public
  // (they are sent to every browser); the button is hidden until all three
  // are set. The browser talks to Google directly: the server never calls
  // Google and stores no Google token. See deploy/server/README.md, Google
  // Drive uploads.
  googleDrivePicker: {
    apiKey: process.env.GOOGLE_PICKER_API_KEY || '',
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID || '',
    // the Google Cloud project number, which the Picker calls its app ID
    appId: process.env.GOOGLE_CLOUD_PROJECT_NUMBER || '',
  },

  // "Ask AI" buttons in the editor toolbar and on compile errors open an
  // outside assistant beside the editor (modules/ask-ai). `url` ends with the
  // query parameter that takes the prompt. Empty turns the buttons off.
  askAi: {
    url: process.env.ASK_AI_URL || '',
    name: process.env.ASK_AI_NAME || 'ChatGPT',
    managed: {
      mode: process.env.ASK_AI_MANAGED_MODE || 'off',
      endpoint: process.env.ASK_AI_ENDPOINT || '',
      model: process.env.ASK_AI_MODEL || '',
      apiKey: process.env.ASK_AI_API_KEY || '',
      policySummary: process.env.ASK_AI_POLICY_SUMMARY || '',
      budgetEpoch: process.env.ASK_AI_BUDGET_EPOCH || '',
      inputNanodollarsPerToken: Number(
        process.env.ASK_AI_INPUT_NANODOLLARS_PER_TOKEN || 0
      ),
      outputNanodollarsPerToken: Number(
        process.env.ASK_AI_OUTPUT_NANODOLLARS_PER_TOKEN || 0
      ),
      userDailyNanodollars: Number(
        process.env.ASK_AI_USER_DAILY_NANODOLLARS || 0
      ),
      globalDailyNanodollars: Number(
        process.env.ASK_AI_GLOBAL_DAILY_NANODOLLARS || 0
      ),
      priceValidUntil: process.env.ASK_AI_PRICE_VALID_UNTIL || '',
    },
  },

  analytics: {
    enabled: false,
  },

  compileBodySizeLimitMb: process.env.COMPILE_BODY_SIZE_LIMIT_MB || 7,

  // The defaults come from overleaf-editor-core so that every service that
  // classifies a file as a doc or as a binary file works from the same list.
  textExtensions: DEFAULT_TEXT_EXTENSIONS.concat(
    parseTextExtensions(process.env.ADDITIONAL_TEXT_EXTENSIONS)
  ),

  // case-insensitive file names that is editable (doc) in the editor
  editableFilenames: DEFAULT_EDITABLE_FILENAMES.slice(),

  // What an imported project leaves out: files of the operating system and of
  // editors, and what LaTeX writes again in every compile. Anything else that
  // is left out here is lost without a word, also when somebody moves a project
  // out and back in. See also FileTypeManager.isBuildOutput.
  fileIgnorePattern:
    process.env.FILE_IGNORE_PATTERN ||
    '**/{{__MACOSX,.git,.svn,.texpadtmp,.R,.venv,venv}{,/**},.DS_Store,._*,.~lock.*,Icon\r,Thumbs.db,desktop.ini,*.{dvi,aux,toc,pdfsync,synctex,synctex(busy),synctex.gz,fdb_latexmk,fls,blg,swp}}',

  validRootDocExtensions: ['tex', 'Rtex', 'ltx', 'Rnw'],

  emailConfirmationDisabled:
    process.env.EMAIL_CONFIRMATION_DISABLED === 'true' || false,

  emailAddressLimit: intFromEnv('EMAIL_ADDRESS_LIMIT', 10),

  enabledServices: (process.env.ENABLED_SERVICES || 'web,api')
    .split(',')
    .map(s => s.trim()),

  // module options
  // ----------
  modules: {
    sanitize: {
      options: {
        allowedTags: [
          'h1',
          'h2',
          'h3',
          'h4',
          'h5',
          'h6',
          'blockquote',
          'p',
          'a',
          'ul',
          'ol',
          'nl',
          'li',
          'b',
          'i',
          'strong',
          'em',
          'strike',
          'code',
          'hr',
          'br',
          'div',
          'table',
          'thead',
          'col',
          'caption',
          'tbody',
          'tr',
          'th',
          'td',
          'tfoot',
          'pre',
          'iframe',
          'img',
          'figure',
          'figcaption',
          'span',
          'source',
          'track',
          'video',
          'del',
        ],
        allowedAttributes: {
          a: [
            'href',
            'name',
            'target',
            'class',
            'event-tracking',
            'event-tracking-ga',
            'event-tracking-label',
            'event-tracking-trigger',
          ],
          div: ['class', 'id', 'style'],
          h1: ['class', 'id'],
          h2: ['class', 'id'],
          h3: ['class', 'id'],
          h4: ['class', 'id'],
          h5: ['class', 'id'],
          h6: ['class', 'id'],
          p: ['class'],
          col: ['width'],
          figure: ['class', 'id', 'style'],
          figcaption: ['class', 'id', 'style'],
          i: ['aria-hidden', 'aria-label', 'class', 'id', 'translate'],
          iframe: [
            'allowfullscreen',
            'frameborder',
            'height',
            'src',
            'style',
            'width',
          ],
          img: ['alt', 'class', 'src', 'style'],
          source: ['src', 'type'],
          span: ['class', 'id', 'style'],
          strong: ['style'],
          table: ['border', 'class', 'id', 'style'],
          td: ['colspan', 'rowspan', 'headers', 'style'],
          th: [
            'abbr',
            'headers',
            'colspan',
            'rowspan',
            'scope',
            'sorted',
            'style',
          ],
          tr: ['class'],
          track: ['src', 'kind', 'srcLang', 'label'],
          video: ['alt', 'class', 'controls', 'height', 'width'],
        },
      },
    },
  },

  overleafModuleImports: {
    // modules to import (an empty array for each set of modules)
    //
    // Restart webpack after making changes.
    //
    createFileModes: [
      Path.resolve(
        __dirname,
        '../modules/zotero/frontend/js/components/zotero-create-file'
      ),
    ],
    devToolbar: [],
    dsNavLibraryLink: [],
    trashPageTabs: [],
    adminUserLibrary: [],
    gitBridge: [],
    publishModalDropdownButton: [],
    publishModalToolbarButton: [],
    tprFileViewInfo: [
      Path.resolve(
        __dirname,
        '../modules/zotero/frontend/js/components/tpr-file-view-info'
      ),
    ],
    tprFileViewRefreshError: [
      Path.resolve(
        __dirname,
        '../modules/zotero/frontend/js/components/tpr-file-view-refresh-error'
      ),
    ],
    tprFileViewRefreshButton: [
      Path.resolve(
        __dirname,
        '../modules/zotero/frontend/js/components/tpr-file-view-refresh-button'
      ),
    ],
    tprFileViewNotOriginalImporter: [
      Path.resolve(
        __dirname,
        '../modules/zotero/frontend/js/components/tpr-file-view-not-original-importer'
      ),
    ],
    contactUsModal: [
      Path.resolve(
        __dirname,
        '../modules/support/frontend/js/components/report-problem-modal.tsx'
      ),
    ],
    sourceEditorExtensions: [
      Path.resolve(
        __dirname,
        '../modules/full-project-search/frontend/js/extensions/replace-in-document.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/paste-table/frontend/js/extensions/paste-table.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/paste-image/frontend/js/extensions/paste-image.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/bib-editor/frontend/js/extensions/bib-editor-extension.ts'
      ),
    ],
    sourceEditorVisualExtensions: [],
    sourceEditorComponents: [
      Path.resolve(
        __dirname,
        '../modules/paste-image/frontend/js/components/paste-image-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/equation-editor/frontend/js/components/equation-editor-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/accessible-pdf/frontend/js/components/accessible-pdf-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/insert-plot/frontend/js/components/insert-plot-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/commutative-diagram/frontend/js/components/commutative-diagram-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/tidy-indentation/frontend/js/components/tidy-indentation-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/my-snippets/frontend/js/components/my-snippets-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/page-setup/frontend/js/components/page-setup-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/iitmandi-logo/frontend/js/components/iitmandi-logo-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/handwriting-input/frontend/js/components/handwriting-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/flowchart-maker/frontend/js/components/flowchart-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/circuit-maker/frontend/js/components/circuit-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/gantt-chart/frontend/js/components/gantt-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/qr-code/frontend/js/components/qr-code-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/matrix-tools/frontend/js/components/matrix-tools-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/read-aloud/frontend/js/components/read-aloud-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/figure-grid/frontend/js/components/figure-grid-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/table-fit/frontend/js/components/table-fit-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/my-details/frontend/js/components/my-details-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/line-fit/frontend/js/components/line-fit-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/equation-picture/frontend/js/components/equation-picture-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/chart-maker/frontend/js/components/chart-maker-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/force-diagram/frontend/js/components/force-diagram-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/chemistry-tools/frontend/js/components/chemistry-tools-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/units-tools/frontend/js/components/units-tools-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/formula-library/frontend/js/components/formula-library-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/picture-editor/frontend/js/components/picture-editor-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/excel-table/frontend/js/components/excel-table-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/box-maker/frontend/js/components/box-maker-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/hindi-typing/frontend/js/components/hindi-typing-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/text-converter/frontend/js/components/text-converter-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/explain-latex/frontend/js/components/explain-latex-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/equation-tools/frontend/js/components/equation-tools-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/table-looks/frontend/js/components/table-looks-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/slide-helper/frontend/js/components/slide-helper-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/question-paper/frontend/js/components/question-paper-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/language-setup/frontend/js/components/language-setup-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/print-setup/frontend/js/components/print-setup-controller.tsx'
      ),
    ],
    pdfLogEntryHeaderActionComponents: [
      Path.resolve(
        __dirname,
        '../modules/ask-ai/frontend/js/components/ask-ai-log-entry-action.tsx'
      ),
    ],
    pdfLogEntryComponents: [],
    pdfLogEntriesComponents: [],
    pdfPreviewPromotions: [
      Path.resolve(
        __dirname,
        '../modules/chapter-compile/frontend/js/components/chapter-compile-banner.tsx'
      ),
    ],
    pdfCompileMenuItems: [
      Path.resolve(
        __dirname,
        '../modules/chapter-compile/frontend/js/components/chapter-compile-menu-items.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/arxiv-export/frontend/js/components/arxiv-download-menu-item.tsx'
      ),
    ],
    diagnosticActions: [],
    sourceEditorCompletionSources: [
      Path.resolve(
        __dirname,
        '../modules/slash-insert/frontend/completions/slash-insert.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/my-snippets/frontend/js/completions.ts'
      ),
    ],
    sourceEditorSymbolPalette: [
      Path.resolve(
        __dirname,
        '../modules/symbol-palette/frontend/components/symbol-palette'
      ),
    ],
    sourceEditorToolbarStartButtons: [],
    sourceEditorToolbarButtonGroups: [
      Path.resolve(
        __dirname,
        '../modules/equation-editor/frontend/js/components/equation-editor-toolbar-button.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/page-setup/frontend/js/components/page-setup-toolbar-button.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/iitmandi-logo/frontend/js/components/iitmandi-logo-toolbar-button.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/handwriting-input/frontend/js/components/handwriting-toolbar-button.tsx'
      ),
    ],
    sourceEditorToolbarComponents: [],
    sourceEditorToolbarEndButtons: [
      Path.resolve(
        __dirname,
        '../modules/ask-ai/frontend/js/components/ask-ai-toolbar-button.tsx'
      ),
    ],
    rootContextProviders: [
      Path.resolve(
        __dirname,
        '../modules/editor-waiting-room/frontend/js/components/editor-place-keeper.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/bib-editor/frontend/js/context/bib-editor-provider.tsx'
      ),
    ],
    mainEditorLayoutModals: [
      Path.resolve(
        __dirname,
        '../modules/reference-picker/frontend/components/reference-picker-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/selected-word-count/frontend/components/selected-word-count-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/revision-cards/frontend/js/components/revision-cards-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/project-map/frontend/js/components/project-map-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/latex-practice/frontend/js/components/latex-practice-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/submit-check/frontend/js/components/submit-check-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/section-words/frontend/js/components/section-words-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/writing-hints/frontend/js/components/writing-hints-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/slides-maker/frontend/js/components/slides-maker-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/help-search/frontend/js/components/help-search-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/reference-check/frontend/js/components/reference-check-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/mail-merge/frontend/js/components/mail-merge-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/slides-handout/frontend/js/components/slides-handout-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/first-steps/frontend/js/components/first-steps-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/study-notes/frontend/js/components/study-notes-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/notebook-import/frontend/js/components/notebook-import-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/compare-files/frontend/js/components/compare-files-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/todo-list/frontend/js/components/todo-list-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/abbreviation-helper/frontend/js/components/abbreviation-helper-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/picture-descriptions/frontend/js/components/picture-descriptions-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/writing-guide/frontend/js/components/writing-guide-controller.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/editor-toolbox/frontend/js/components/toolbox-commands.tsx'
      ),
    ],
    mainEditorLayoutPanels: [],
    pythonRunner: [
      Path.resolve(
        __dirname,
        '../modules/python-runner/frontend/js/components/layout/python-editor-split'
      ),
    ],
    langFeedbackLinkingWidgets: [],
    labsExperiments: [],
    integrationLinkingWidgets: [
      Path.resolve(
        __dirname,
        '../modules/github-sync/frontend/js/components/github-sync-widget.tsx'
      ),
    ],
    referenceLinkingWidgets: [
      Path.resolve(
        __dirname,
        '../modules/zotero/frontend/js/components/zotero-widget'
      ),
    ],
    importProjectFromGithubModalWrapper: [
      Path.resolve(
        __dirname,
        '../modules/github-sync/frontend/js/components/import-from-github-modal-wrapper.tsx'
      ),
    ],
    importProjectFromGithubMenu: [
      Path.resolve(
        __dirname,
        '../modules/github-sync/frontend/js/components/import-from-github-menu.tsx'
      ),
    ],
    newProjectConversionMenu: [
      Path.resolve(
        __dirname,
        '../modules/conversion-pilot/frontend/js/components/conversion-menu-item.tsx'
      ),
    ],
    newProjectConversionModal: [
      Path.resolve(
        __dirname,
        '../modules/conversion-pilot/frontend/js/components/conversion-modal.tsx'
      ),
    ],
    editorLeftMenuSync: [],
    editorLeftMenuManageTemplate: [],
    menubarExtraComponents: [
      Path.resolve(
        __dirname,
        '../modules/template-gallery/frontend/js/features/template/components/menubar-manage-template'
      ),
      Path.resolve(
        __dirname,
        '../modules/arxiv-export/frontend/js/components/arxiv-download-command.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/bib-tidy/frontend/js/components/tidy-bib-command.tsx'
      ),
    ],
    insertMenuSections: [
      Path.resolve(
        __dirname,
        '../modules/iitmandi-logo/frontend/js/insert-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/equation-editor/frontend/js/insert-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/accessible-pdf/frontend/js/insert-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/insert-plot/frontend/js/insert-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/commutative-diagram/frontend/js/insert-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/editor-toolbox/frontend/js/insert-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/my-snippets/frontend/js/insert-menu-sections.ts'
      ),
    ],
    formatMenuSections: [
      Path.resolve(
        __dirname,
        '../modules/page-setup/frontend/js/format-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/table-fit/frontend/js/format-menu-sections.ts'
      ),
      Path.resolve(
        __dirname,
        '../modules/tidy-indentation/frontend/js/format-menu-sections.ts'
      ),
    ],
    oauth2Server: [
      Path.resolve(
        __dirname,
        '../modules/git-bridge/frontend/js/widget/components/git-integration-widget.tsx'
      ),
    ],
    managedGroupSubscriptionEnrollmentNotification: [],
    managedGroupEnrollmentInvite: [],
    ssoCertificateInfo: [],
    domainVerificationLabel: [],
    domainVerificationToken: [],
    v1ImportDataScreen: [],
    snapshotUtils: [],
    visualEditorProviders: [
      Path.resolve(
        __dirname,
        '../modules/bib-editor/frontend/js/bib-editor-visual-provider.ts'
      ),
    ],
    usGovBanner: [],
    rollingBuildsUpdatedAlert: [],
    offlineModeToolbarButtons: [],
    projectListSidebarLower: [
      Path.resolve(
        __dirname,
        '../modules/storage-quota/frontend/js/components/storage-meter.tsx'
      ),
    ],
    projectListNotifications: [
      Path.resolve(
        __dirname,
        '../modules/storage-quota/frontend/js/components/storage-notification.tsx'
      ),
    ],
    settingsEntries: [
      Path.resolve(
        __dirname,
        '../modules/storage-quota/frontend/js/components/storage-section.tsx'
      ),
    ],
    autoCompleteExtensions: [
      Path.resolve(
        __dirname,
        '../modules/reference-picker/frontend/extensions/reference-picker-keybinding.ts'
      ),
    ],
    sectionTitleGenerators: [],
    toastGenerators: [
      Path.resolve(
        __dirname,
        '../frontend/js/features/pdf-preview/components/synctex-toasts'
      ),
      Path.resolve(
        __dirname,
        '../modules/python-runner/frontend/js/components/editor/python/python-output-toasts'
      ),
      Path.resolve(
        __dirname,
        '../modules/bib-tidy/frontend/js/components/tidy-bib-toasts.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/paste-image/frontend/js/components/paste-image-toasts.tsx'
      ),
    ],
    editorSidebarComponents: [
      Path.resolve(
        __dirname,
        '../modules/full-project-search/frontend/js/components/full-project-search.tsx'
      ),
    ],
    fileTreeToolbarComponents: [
      Path.resolve(
        __dirname,
        '../modules/full-project-search/frontend/js/components/full-project-search-button.tsx'
      ),
    ],
    fullProjectSearchPanel: [
      Path.resolve(
        __dirname,
        '../modules/full-project-search/frontend/js/components/full-project-search.tsx'
      ),
    ],
    integrationPanelComponents: [
      Path.resolve(
        __dirname,
        '../modules/github-sync/frontend/js/components/github-integration-card.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/git-bridge/frontend/js/card/components/git-integration-card.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/zotero/frontend/js/components/zotero-integration-card.tsx'
      ),
    ],
    referenceSearchSetting: [],
    settingsModalEditorTabSections: [],
    settingsModalSpellcheckSections: [],
    editorFloatingMenuActions: [],
    errorLogsComponents: [],
    referenceIndices: [
      Path.resolve(
        __dirname,
        '../modules/reference-picker/frontend/reference-index/advanced-reference-index.ts'
      ),
    ],
    railEntries: [
      Path.resolve(
        __dirname,
        '../modules/project-health/frontend/js/project-health-rail-entry.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/project-inspection/frontend/js/project-inspection-rail-entry.tsx'
      ),
      Path.resolve(
        __dirname,
        '../modules/editor-toolbox/frontend/js/toolbox-rail-entry.tsx'
      ),
    ],
    railPopovers: [
      Path.resolve(
        __dirname,
        '../modules/editor-toolbox/frontend/js/toolbox-rail-popover.ts'
      ),
    ],
    railActions: [],
    railModals: [],
  },

  moduleImportSequence: [
    'history-v1',
    'launchpad',
    'server-ce-scripts',
    'sandboxed-compiles',
    'symbol-palette',
    'reference-picker',
    'slash-insert',
    'handwriting-input',
    'equation-editor',
    'insert-plot',
    'commutative-diagram',
    'tidy-indentation',
    'my-snippets',
    'editor-toolbox',
    'flowchart-maker',
    'circuit-maker',
    'gantt-chart',
    'qr-code',
    'matrix-tools',
    'revision-cards',
    'project-map',
    'latex-practice',
    'read-aloud',
    'figure-grid',
    'table-fit',
    'my-details',
    'line-fit',
    'equation-picture',
    'submit-check',
    'section-words',
    'writing-hints',
    'slides-maker',
    'help-search',
    'chart-maker',
    'force-diagram',
    'chemistry-tools',
    'units-tools',
    'formula-library',
    'picture-editor',
    'excel-table',
    'box-maker',
    'hindi-typing',
    'text-converter',
    'explain-latex',
    'reference-check',
    'mail-merge',
    'slides-handout',
    'equation-tools',
    'table-looks',
    'slide-helper',
    'question-paper',
    'language-setup',
    'print-setup',
    'first-steps',
    'study-notes',
    'notebook-import',
    'compare-files',
    'todo-list',
    'abbreviation-helper',
    'picture-descriptions',
    'writing-guide',
    'track-changes',
    'authentication/ldap',
    'authentication/saml',
    'authentication/oidc',
    'admin-tools', // import after authentication
    'registration-page', // import after authentication
    'instance-stats',
    'template-gallery',
    'git-bridge',
    'github-sync',
    'zotero',
    'editor-waiting-room',
    'storage-quota',
    'profile-photo',
    'source-code',
    'iitmandi-logo',
    'retention',
    'chapter-compile',
    'arxiv-export',
    'ask-ai',
    'support',
    'conversion-pilot', // off unless CONVERSION_PILOT_ENABLED=true or PDF_TO_WORD_ENABLED=true
    'word-import', // off unless ENABLE_WORD_IMPORT=true and SANDBOXED_COMPILES=true
    'project-inspection',
    'bib-editor',
    'landing-page', // off unless LANDING_PAGE_ENABLED=true
  ],
  viewIncludes: {},

  csp: {
    enabled: process.env.CSP_ENABLED === 'true',
    reportOnly: process.env.CSP_REPORT_ONLY === 'true',
    reportPercentage: parseFloat(process.env.CSP_REPORT_PERCENTAGE) || 0,
    reportUri: process.env.CSP_REPORT_URI,
    exclude: [],
    viewDirectives: {
      'app/views/project/ide-react': [`img-src 'self' data: blob:`],
    },
  },
  unsupportedBrowsers: {
    ie: '<=11',
    safari: '<15',
    firefox: '<=78',
  },

  // ID of the IEEE brand in the rails app
  ieeeBrandId: intFromEnv('IEEE_BRAND_ID', 15),

  managedUsers: {
    enabled: false,
  },

  // 'export' offers the downloads as Word, web page and Markdown alone, 'true'
  // the imports as well
  // The visual editor of .bib files, and finding a symbol by drawing it
  enableBibEditor: process.env.BIB_EDITOR_ENABLED === 'true',
  enableSymbolRecognition: process.env.SYMBOL_RECOGNITION_ENABLED === 'true',
  // Names of tools to leave out of the editor, such as circuit-maker; the list
  // is in modules/editor-toolbox/frontend/js/tool-switch.ts
  editorToolsOff: (process.env.EDITOR_TOOLS_OFF || '')
    .split(',')
    .map(name => name.trim())
    .filter(Boolean),
  enableProfilePhoto: process.env.PROFILE_PHOTO_ENABLED !== 'false',
  enablePandocConversions: ['true', 'export'].includes(
    process.env.ENABLE_PANDOC_CONVERSIONS
  ),
  enablePandocImports: process.env.ENABLE_PANDOC_CONVERSIONS === 'true',

  // Import of Word files as LaTeX projects (modules/word-import). CLSI reads
  // the same variables and converts the files in a sandboxed container.
  enableWordImport:
    process.env.ENABLE_WORD_IMPORT === 'true' &&
    process.env.SANDBOXED_COMPILES === 'true',

  oauthProviders: {
    ...(process.env.EXTERNAL_AUTH &&
      process.env.EXTERNAL_AUTH.includes('oidc') && {
        [process.env.OVERLEAF_OIDC_PROVIDER_ID || 'oidc']: {
          name: process.env.OVERLEAF_OIDC_PROVIDER_NAME || 'OIDC Provider',
          descriptionKey: process.env.OVERLEAF_OIDC_PROVIDER_DESCRIPTION,
          descriptionOptions: {
            link: process.env.OVERLEAF_OIDC_PROVIDER_INFO_LINK,
          },
          hideWhenNotLinked: process.env.OVERLEAF_OIDC_PROVIDER_HIDE_NOT_LINKED
            ? process.env.OVERLEAF_OIDC_PROVIDER_HIDE_NOT_LINKED.toLowerCase() ===
              'true'
            : undefined,
          linkPath: '/oidc/login',
        },
      }),
  },

  splitTestOverrides: {
    'themed-modals': 'enabled',
    'overleaf-code': 'enabled',
    'editor-tabs': 'enabled',
    'writefull-toolbar-migration': 'enabled',
    'focus-mode': 'enabled',
    'command-palette': 'enabled',
    'chat-edit-delete': 'enabled',
    'word-count-client': 'enabled',
    ...(process.env.ENABLE_PANDOC_CONVERSIONS === 'true'
      ? {
          'import-docx': 'enabled',
          'import-markdown': 'enabled',
        }
      : {}),
    ...(['true', 'export'].includes(process.env.ENABLE_PANDOC_CONVERSIONS)
      ? {
          'export-docx': 'enabled',
          'export-html': 'enabled',
          'export-markdown': 'enabled',
        }
      : {}),
    ...(process.env.OVERLEAF_HISTORY_RESTORE?.toLowerCase() === 'true'
      ? {
          'history-ranges-support': 'enabled',
          'revert-file': 'enabled',
          'revert-project': 'enabled',
        }
      : {}),
  },
}

module.exports.mergeWith = function (overrides) {
  return merge(overrides, module.exports)
}
