import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import cheerio from 'cheerio'
import pug from 'pug'
import { describe, expect, it } from 'vitest'
import { HELP_PICTURES } from '../../../../../../doc/testing/fixtures/editor-features/help-pictures.mjs'
import { GUIDE_PICTURES } from '../../../../../../doc/testing/fixtures/browser-checks/guide-pictures.mjs'
import {
  HELP_PICTURES_DIR,
  createHelpPictureLookup,
} from '../../../../app/src/Features/StaticPages/HelpPictures.mjs'

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../../../../..'
)
const viewsDir = path.join(repoRoot, 'services/web/app/views')
const helpPicturesScriptPath = path.join(
  repoRoot,
  'doc/testing/fixtures/editor-features/help-pictures.mjs'
)
const guidePicturesScriptPath = path.join(
  repoRoot,
  'doc/testing/fixtures/browser-checks/guide-pictures.mjs'
)
const contentScssPath = path.join(
  repoRoot,
  'services/web/frontend/stylesheets/pages/content.scss'
)

const ALL_PICTURES = [...HELP_PICTURES, ...GUIDE_PICTURES]

function getSetting(settings, pathKey) {
  return pathKey.split('.').reduce((value, key) => value?.[key], settings)
}

function setSetting(pathKey, value) {
  const parts = pathKey.split('.')
  const root = {}
  let current = root
  for (let i = 0; i < parts.length - 1; i++) {
    current[parts[i]] = {}
    current = current[parts[i]]
  }
  current[parts[parts.length - 1]] = value
  return root
}

function stripJsComments(source) {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:\\])\/\/[^\n]*/gm, '$1')
}

function extractScriptStepNames(scriptSource) {
  const names = new Set()
  const cleaned = stripJsComments(scriptSource)
  const stepRe =
    /\b(?:step|capture)\(\s*(?:[A-Za-z_$][\w$]*\s*,\s*)?['"]([a-z0-9-]+)['"]/g
  let match
  while ((match = stepRe.exec(cleaned)) !== null) {
    names.add(match[1])
  }
  return names
}

function findUnmatchedGuidePictures(guides, scriptSteps) {
  const missing = []
  for (const { guide, pictures } of guides) {
    for (const name of pictures) {
      if (!scriptSteps.has(name)) {
        missing.push(`${guide}: ${name}`)
      }
    }
  }
  return missing
}

function renderHelp(
  settings,
  { helpPictureFile = name => `${name}.webp`, emailEnabled } = {}
) {
  return pug.renderFile(path.join(viewsDir, 'general/help.pug'), {
    basedir: viewsDir,
    // compile the page once, not for every test: on a busy machine that took
    // some tests past their time limit
    cache: true,
    settings: {
      appName: 'IIT Mandi LaTeX',
      adminEmail: 'help@example.edu',
      i18n: { subdomainLang: {} },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      devToolbar: { enabled: false },
      projectHardDeletionDelay: 86400000 * 90,
      ...settings,
    },
    nav: { left_footer: [], right_footer: [], header_extras: [] },
    suppressNavbar: true,
    suppressFooter: true,
    suppressPugCookieBanner: true,
    suppressAnalytics: true,
    csrfToken: 'csrf',
    scriptNonce: 'nonce',
    currentLngCode: 'en',
    currentUrl: '/learn',
    entrypointStyles: () => [],
    entrypointScripts: () => [],
    buildCssPath: () => '/main.css',
    buildJsPath: () => '/main.js',
    buildImgPath: p => `/img/${p}`,
    buildBaseAssetPath: () => '/',
    translate: key => key,
    hasFeature: () => false,
    hasAdminAccess: () => false,
    getUserEmail: () => '',
    getLoggedInUserId: () => undefined,
    getSessionUser: () => undefined,
    moduleIncludes: () => '',
    ExposedSettings: { emailEnabled },
    helpPictureFile,
  })
}

describe('sharing help', () => {
  it('explains where the friend accepts an invitation when email is off', () => {
    const withEmailOff = renderHelp({}, { emailEnabled: false })
    expect(withEmailOff).toContain('refresh their project list')
    expect(withEmailOff).toContain('<strong>Join Project</strong>')
    expect(withEmailOff).toContain('id="faq-invitation-missing"')
    expect(renderHelp({}, { emailEnabled: true })).not.toContain(
      'refresh their project list'
    )
  })
})

describe('help on what leaves the site', () => {
  it('says that Report a problem opens an email app only when the site sends no email', () => {
    const settings = {
      nav: {
        left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
        right_footer: [],
        header_extras: [],
      },
    }
    const button = '<strong>Open in email app</strong>'
    expect(renderHelp(settings, { emailEnabled: false })).toContain(button)
    expect(renderHelp(settings, { emailEnabled: true })).not.toContain(button)
  })

  it('names Ask AI as an outside service only when it is one', () => {
    const text = 'sends your text to an outside service only if'
    expect(
      renderHelp({ askAi: { url: 'https://ask.example.com/?q=' } })
    ).toContain(text)
    expect(renderHelp({ askAi: { managed: { mode: 'local' } } })).not.toContain(
      text
    )
    expect(renderHelp({})).not.toContain(text)
  })

  it('says how long sign-in records are kept only when they are removed', () => {
    expect(renderHelp({ retention: { auditLogDays: 90 } })).toContain(
      'for 90 days'
    )
    expect(renderHelp({})).not.toContain('It keeps a record of sign-ins')
  })
})

describe('import help', () => {
  it('explains how to import projects, with the size limit from settings.maxUploadSize', () => {
    const html = renderHelp({ maxUploadSize: 20 * 1024 * 1024 })
    expect(html).toContain('href="#import"')
    expect(html).toContain('id="import"')
    expect(html).toContain('.zip file can be at most 20 MB.')
    expect(renderHelp({})).not.toContain('.zip file can be at most')

    expect(html).toContain('<strong>Import from Overleaf</strong>')
    expect(html).toContain('<strong>Select a .zip file</strong>')
    expect(html).toContain('The download contains one .zip file per project.')
    expect(html).toContain('Leave a project ticked to skip it by name.')
    expect(html).toContain('Unticked projects are imported as new copies.')
    expect(html).toContain('the same as in an earlier import is skipped')
    expect(html).toContain('first compile results')
    expect(html).toContain('<strong>Share</strong> in the report')
  })

  it('lists the import instructions and compile checks in reading order', () => {
    const html = renderHelp({})
    const importSections = [
      'existing-work',
      'import',
      'import-check',
      'mendeley',
    ]
    // The page has a wide and a narrow table of contents.
    const links = cheerio
      .load(html)('.help-contents a')
      .get()
      .map(link => link.attribs.href.slice(1))
      .filter(id => importSections.includes(id))
    expect(links).toEqual([...importSections, ...importSections])
    expect(html).toContain('id="import-check"')
  })
})

const EVERYTHING_ON = {
  oidc: { enable: true },
  defaultFeatures: { compileTimeout: 120 },
  compileQueue: { slots: 4, turnMs: 60000 },
  storageQuota: { defaultMB: 500, maxMB: 5000 },
  editorPlaces: { limit: 100, maxLimit: 200, idleMinutes: 30 },
  retention: { trashDays: 7 },
  shareLinksCanEdit: false,
  allowedImageNames: [{ imageDesc: 'TeX Live 2026' }],
  nav: {
    left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
    right_footer: [],
    header_extras: [],
  },
  askAi: { url: 'https://ask.example.com/?q=', name: 'Helper' },
  handwriting: { enabled: true },
  conversionPilot: {
    latex: true,
    word: true,
    maxBytes: 20 * 1024 * 1024,
    maxPages: 50,
  },
  enablePandocConversions: true,
  enableGitBridge: true,
  enableWordImport: true,
  enableBibEditor: true,
  enableSymbolRecognition: true,
  projectInspection: { enable: true },
}

const EVERYTHING_OFF = {
  oidc: { enable: false },
  compileQueue: { slots: 0, turnMs: 0 },
  storageQuota: { defaultMB: 0, maxMB: 0 },
  editorPlaces: { limit: 0 },
  retention: { trashDays: 0 },
  askAi: { url: '', name: 'Helper', managed: { mode: 'off' } },
  handwriting: { enabled: false },
  enablePandocConversions: false,
  enableGitBridge: false,
  enableWordImport: false,
  enableBibEditor: false,
  enableSymbolRecognition: false,
  projectInspection: { enable: false },
}

// Sections that a setting switches on
const OPTIONAL_SECTIONS = [
  'storage',
  'ask-ai',
  'handwriting',
  'pdf-to-word',
  'editor-waiting-room',
  'git',
  'bibliography',
  'draw-symbol',
]

describe('help.pug', () => {
  it.each([
    ['everything on', EVERYTHING_ON, true],
    ['everything off', EVERYTHING_OFF, false],
    ['no setting at all', {}, false],
  ])(
    'has a target for each link of its contents with %s',
    (_, settings, on) => {
      const $ = cheerio.load(renderHelp(settings))
      const linksIn = selector =>
        $(selector)
          .find('a')
          .get()
          .map(link => $(link).attr('href').replace(/^#/, ''))
      const contents = linksIn('.help-contents-side')

      // the list beside the text and the folded one of narrow screens
      expect(contents.length).toBeGreaterThan(10)
      expect(linksIn('.help-contents-folded')).toEqual(contents)

      const ids = $('[id]')
        .get()
        .map(element => $(element).attr('id'))
      expect(new Set(ids).size).toBe(ids.length)
      const links = $('main a[href^="#"]')
        .get()
        .map(link => $(link).attr('href').slice(1))
      expect(links.filter(id => !ids.includes(id))).toEqual([])

      // and no section is missing from the contents, or listed out of order
      const sections = $('.help-article')
        .find('h2[id], h3[id]')
        .get()
        .map(heading => $(heading).attr('id'))
        .filter(id => id !== 'which-template')
      expect(contents).toEqual(sections)

      for (const id of OPTIONAL_SECTIONS) {
        expect(sections.includes(id), id).toBe(on)
      }
    }
  )

  it.each([
    ['enableWordImport', { enableWordImport: true }, 'Word document</strong>'],
    [
      'enableWordImport first visit',
      { enableWordImport: true },
      'Import Word document</strong>',
    ],
    ['enableBibEditor', { enableBibEditor: true }, 'id="bibliography"'],
    [
      'enableSymbolRecognition',
      { enableSymbolRecognition: true },
      'id="draw-symbol"',
    ],
    [
      'projectInspection',
      { projectInspection: { enable: true } },
      'Analyze Project',
    ],
  ])('describes what %s switches on only while it is on', (_, on, text) => {
    expect(renderHelp(on)).toContain(text)
    expect(renderHelp({})).not.toContain(text)
    expect(renderHelp(EVERYTHING_OFF)).not.toContain(text)
  })

  it('always says how to bring in a .zip file, and what the last compile missed', () => {
    for (const settings of [EVERYTHING_ON, EVERYTHING_OFF, {}]) {
      const html = renderHelp(settings)
      expect(html).toContain('Existing project (.zip)')
      expect(html).toContain('Import from Overleaf')
      expect(html).toContain('Project health')
    }
  })

  it('points from the Word export to the Word import only when both are on', () => {
    const answer = settings =>
      cheerio.load(renderHelp(settings))('#faq-export-word').html()
    const link = 'href="#existing-work"'
    expect(answer(EVERYTHING_ON)).toContain(link)
    expect(answer({ enablePandocConversions: true })).not.toContain(link)
    expect(answer({ enableWordImport: true })).toBeNull()
  })

  it('says that Ask AI is an outside service, unless the site runs its own', () => {
    const outside = renderHelp({
      askAi: { url: 'https://ask.example.com/?q=', name: 'Helper' },
    })
    expect(outside).toContain('Open Helper</strong>')
    expect(outside).toContain('Helper is an outside service')
    expect(outside).not.toContain('Undo restores the original text')

    // the site's own comes first, as in the editor
    const managed = renderHelp({
      askAi: {
        url: 'https://ask.example.com/?q=',
        name: 'Helper',
        managed: { mode: 'local' },
      },
    })
    expect(managed).toContain('Undo restores the original text')
    expect(managed).not.toContain('is an outside service')
  })

  it('says that a photo is sent whole as soon as it is chosen', () => {
    const html = renderHelp({ handwriting: { enabled: true } })
    expect(html).toContain(
      'The whole picture is sent to this server and read as soon as you choose it'
    )
    expect(html).not.toContain('The picture stays in your browser')
  })

  it('describes PDF to Word with its limits, only while that conversion is on', () => {
    const limits = { maxBytes: 20 * 1024 * 1024, maxPages: 50 }
    const html = renderHelp({
      conversionPilot: { latex: false, word: true, ...limits },
    })
    expect(html).toContain('id="pdf-to-word"')
    expect(html).toContain('of up to 20 MB and 50 pages')
    // the Word export it points to is off here
    expect(html).not.toContain('href="#faq-export-word"')

    // PDF to LaTeX has the same settings object, but no help yet
    expect(
      renderHelp({ conversionPilot: { latex: true, word: false, ...limits } })
    ).not.toContain('pdf-to-word')
  })

  it('formats storageQuota values the same way as storage-status.ts', () => {
    const html = renderHelp({
      storageQuota: { defaultMB: 5000, maxMB: 10240 },
    })
    expect(html).toContain('Each account has 4.9 GB')
    expect(html).toContain('up to 10 GB')
    expect(html).not.toContain('5000 MB')
    expect(html).not.toContain('10240 MB')
  })

  it('keeps MB values below 1024 MB', () => {
    const html = renderHelp({
      storageQuota: { defaultMB: 500, maxMB: 500 },
    })
    expect(html).toContain('Each account has 500 MB')
  })

  it('names the Google account sign-in when oidc is enabled and keeps the generic text otherwise', () => {
    const oidcHtml = renderHelp({ oidc: { enable: true } })
    expect(oidcHtml).toContain('Sign in with your IIT Mandi Google account.')
    expect(oidcHtml).not.toContain('account provided')

    const localHtml = renderHelp({ oidc: { enable: false } })
    expect(localHtml).toContain(
      'Sign in using the account provided for IIT Mandi LaTeX.'
    )
  })

  it('names the compile time limit from settings.defaultFeatures.compileTimeout', () => {
    const html = renderHelp({ defaultFeatures: { compileTimeout: 120 } })
    expect(html).toContain('Every compile has a time limit of 120 seconds.')

    const fallbackHtml = renderHelp({ defaultFeatures: {} })
    expect(fallbackHtml).toContain('Every compile has a time limit.')
  })

  it('shows the Git section with limits and troubleshooting only when Git is on', () => {
    const offHtml = renderHelp({ enableGitBridge: false })
    expect(offHtml).not.toContain('id="git"')
    expect(offHtml).not.toContain('Git LFS is not supported')

    const gitOnly = renderHelp({ enableGitBridge: true })
    expect(gitOnly).toContain('id="git"')
    expect(gitOnly).toContain('enter <code>git</code>')
    expect(gitOnly).toContain('up to 10 tokens')
    expect(gitOnly).toContain('50 MB')
    expect(gitOnly).toContain('Git LFS is not supported')
    expect(gitOnly).toContain('<code>.git</code>')
    expect(gitOnly).not.toContain('storage space</a>')

    const gitWithQuota = renderHelp({
      enableGitBridge: true,
      storageQuota: { defaultMB: 500, maxMB: 500 },
    })
    expect(gitWithQuota).toContain('storage space</a>')
  })

  it('hides the handwriting section when handwriting is off and shows it when enabled', () => {
    const offHtml = renderHelp({ handwriting: { enabled: false } })
    expect(offHtml).not.toContain('id="handwriting"')

    const onHtml = renderHelp({ handwriting: { enabled: true } })
    expect(onHtml).toContain('id="handwriting"')
  })

  it('states that glossaries, nomenclature and memoize extra pages are handled automatically', () => {
    const html = renderHelp({})
    expect(html).not.toContain('is not printed here yet')
    expect(html).toContain('\\makenomenclature')
    expect(html).toContain('\\printnomenclature')
    expect(html).toContain('runs again automatically')
    expect(html).not.toContain('the next compile removes it')
  })

  it('mentions the Ask AI sparkle button only for valid Ask AI modes or a URL', () => {
    for (const mode of ['local', 'api']) {
      const html = renderHelp({
        askAi: { managed: { mode } },
      })
      expect(html).toContain('id="ask-ai"')
      expect(html).toContain('Click the sparkle button on the error to ask AI')
    }

    for (const mode of ['off', 'enabled', '', undefined]) {
      const html = renderHelp({
        askAi: { managed: { mode } },
      })
      expect(html).not.toContain('id="ask-ai"')
      expect(html).not.toContain('Click the sparkle button on the error')
    }
  })

  it('gates /report-problem links behind the footer route and valid adminEmail', () => {
    const noSupportHtml = renderHelp({
      adminEmail: 'placeholder@example.com',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
    })
    expect(noSupportHtml).not.toContain('href="/report-problem"')
    expect(noSupportHtml).not.toContain('placeholder@example.com')

    const routeWithoutEmailHtml = renderHelp({
      adminEmail: 'placeholder@example.com',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: {
        left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
        right_footer: [],
        header_extras: [],
      },
    })
    expect(routeWithoutEmailHtml).not.toContain('href="/report-problem"')
    expect(routeWithoutEmailHtml).not.toContain('placeholder@example.com')
    expect(routeWithoutEmailHtml).not.toContain(
      'The page also shows the support address.'
    )

    for (const badEmail of [
      'a@b.c',
      'a@b.123',
      'a@b..com',
      'a<x>@example.com',
      'a@example.com?bcc=b@example.com',
      'a@example.com&bcc=b@example.com',
      'a@example.com#frag',
    ]) {
      const badHtml = renderHelp({
        adminEmail: badEmail,
        storageQuota: { defaultMB: 500, maxMB: 500 },
        nav: {
          left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
          right_footer: [],
          header_extras: [],
        },
      })
      expect(badHtml).not.toContain('href="mailto:')
      expect(badHtml).not.toContain('href="/report-problem"')
    }

    const mailOnlyHtml = renderHelp({
      adminEmail: 'support@example.edu',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
    })
    expect(mailOnlyHtml).not.toContain('href="/report-problem"')
    expect(mailOnlyHtml).toContain('href="mailto:support@example.edu"')

    const queryLocalHtml = renderHelp({
      adminEmail: 'help?desk+latex@example.com',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
    })
    expect(queryLocalHtml).toContain(
      'href="mailto:help%3Fdesk%2Blatex@example.com"'
    )

    const fullHtml = renderHelp({
      adminEmail: 'help+latex@example.edu',
      storageQuota: { defaultMB: 500, maxMB: 500 },
      nav: {
        left_footer: [{ text: 'report_a_problem', url: '/report-problem' }],
        right_footer: [],
        header_extras: [],
      },
    })
    expect(fullHtml).toContain('href="/report-problem"')
    expect(fullHtml).toContain('href="mailto:help%2Blatex@example.edu"')
  })

  it('renders cleanly signed out with the navbar and thin footer', () => {
    const html = pug.renderFile(path.join(viewsDir, 'general/help.pug'), {
      basedir: viewsDir,
      settings: {
        appName: 'IIT Mandi LaTeX',
        adminEmail: 'help@example.edu',
        i18n: { subdomainLang: {} },
        nav: { left_footer: [], right_footer: [], header_extras: [] },
        devToolbar: { enabled: false },
        projectHardDeletionDelay: 86400000 * 90,
        oidc: { enable: true },
        defaultFeatures: { compileTimeout: 120 },
        storageQuota: { defaultMB: 5000, maxMB: 5000 },
      },
      nav: { left_footer: [], right_footer: [], header_extras: [] },
      showThinFooter: true,
      suppressPugCookieBanner: true,
      suppressAnalytics: true,
      csrfToken: 'csrf',
      scriptNonce: 'nonce',
      currentLngCode: 'en',
      currentUrl: '/learn',
      entrypointStyles: () => [],
      entrypointScripts: () => [],
      buildCssPath: () => '/main.css',
      buildJsPath: () => '/main.js',
      buildImgPath: p => `/img/${p}`,
      buildBaseAssetPath: () => '/',
      translate: key => key,
      hasFeature: () => false,
      hasAdminAccess: () => false,
      canRedirectToAdminDomain: () => false,
      getUserEmail: () => '',
      getLoggedInUserId: () => undefined,
      getSessionUser: () => undefined,
      moduleIncludes: () => '',
      ExposedSettings: {},
    })
    expect(html).toContain('href="/login"')
    expect(html).toContain('href="/license"')
  })

  it('lists every picture in the shared script lists with alt text, size, lazy loading and caption', () => {
    expect(HELP_PICTURES.length).toBeGreaterThan(0)
    expect(HELP_PICTURES.length).toBeLessThanOrEqual(8)
    expect(GUIDE_PICTURES.length).toBeGreaterThan(0)
    const names = ALL_PICTURES.map(picture => picture.name)
    expect(new Set(names).size).toBe(names.length)
    for (const picture of ALL_PICTURES) {
      expect(picture.name).toMatch(/^[a-z0-9-]+$/)
      expect(Number.isInteger(picture.width) && picture.width > 0).toBe(true)
      expect(Number.isInteger(picture.height) && picture.height > 0).toBe(true)
    }

    const $ = cheerio.load(renderHelp(EVERYTHING_ON))
    const byName = new Map(ALL_PICTURES.map(picture => [picture.name, picture]))
    const imgs = $('main img').get()
    const seen = []

    for (const img of imgs) {
      const el = $(img)
      const src = el.attr('src') || ''
      const match = src.match(/^\/img\/help\/([a-z0-9-]+)\.(webp|png)$/)
      expect(match, `unexpected image src: ${src}`).not.toBeNull()
      const name = match[1]
      seen.push(name)

      const entry = byName.get(name)
      expect(
        entry,
        `${name} must be in HELP_PICTURES or GUIDE_PICTURES`
      ).toBeDefined()
      expect((el.attr('alt') || '').trim().length, name).toBeGreaterThanOrEqual(
        10
      )
      expect(el.attr('loading'), name).toBe('lazy')
      expect(Number(el.attr('width')), name).toBe(entry.width)
      expect(Number(el.attr('height')), name).toBe(entry.height)

      const figure = el.closest('figure.help-figure')
      expect(figure.length, name).toBe(1)
      expect(
        figure.find('figcaption').text().trim().length,
        name
      ).toBeGreaterThan(0)
    }

    expect(new Set(seen).size).toBe(seen.length)
    expect(seen.sort()).toEqual([...names].sort())
  })

  it('reports any guide that names a picture with no matching step in the scripts', () => {
    const scriptSteps = new Set([
      ...extractScriptStepNames(
        fs.readFileSync(helpPicturesScriptPath, 'utf8')
      ),
      ...extractScriptStepNames(
        fs.readFileSync(guidePicturesScriptPath, 'utf8')
      ),
    ])
    const $ = cheerio.load(renderHelp(EVERYTHING_ON))
    const guides = []
    $('main img').each((_, img) => {
      const el = $(img)
      const src = el.attr('src') || ''
      const match = src.match(/^\/img\/help\/([a-z0-9-]+)\.(webp|png)$/)
      const section =
        el.closest('details[id]').attr('id') ||
        el.closest('figure').prevAll('h2[id], h3[id]').first().attr('id') ||
        el.closest('ul, ol').prevAll('h2[id], h3[id]').first().attr('id') ||
        'learn'
      guides.push({
        guide: `help.pug#${section}`,
        pictures: [match ? match[1] : src],
      })
    })
    expect(findUnmatchedGuidePictures(guides, scriptSteps)).toEqual([])
    expect(
      findUnmatchedGuidePictures(
        [{ guide: 'help.pug#templates', pictures: ['missing-step-picture'] }],
        scriptSteps
      )
    ).toEqual(['help.pug#templates: missing-step-picture'])
    // Comments, uppercase, underscores and non-ASCII names must not match.
    const commentedOnly = extractScriptStepNames(
      "// capture('ghost-pic')\n/* step('block-ghost', () => {}) */\nstep(page, 'real-step', () => {})"
    )
    expect([...commentedOnly]).toEqual(['real-step'])
    expect(
      findUnmatchedGuidePictures(
        [
          {
            guide: 'help.pug#templates',
            pictures: ['ghost-pic', 'block-ghost', 'चित्र.webp', 'BAD_NAME'],
          },
        ],
        commentedOnly
      )
    ).toEqual([
      'help.pug#templates: ghost-pic',
      'help.pug#templates: block-ghost',
      'help.pug#templates: चित्र.webp',
      'help.pug#templates: BAD_NAME',
    ])
    for (const picture of GUIDE_PICTURES) {
      expect(
        scriptSteps.has(picture.name),
        `guide-pictures.mjs has no step for ${picture.name}`
      ).toBe(true)
    }
  })

  it('shows a picture only when the file exists and prefers WebP over PNG', () => {
    const parentDir = fs.mkdtempSync(path.join(os.tmpdir(), 'help-pics-'))
    const dir = path.join(parentDir, 'help')
    try {
      fs.mkdirSync(dir)
      fs.writeFileSync(path.join(dir, 'template-gallery.png'), 'png')
      fs.writeFileSync(path.join(dir, 'compiler-settings.png'), 'png')
      fs.writeFileSync(path.join(dir, 'compiler-settings.webp'), 'webp')
      fs.writeFileSync(path.join(dir, 'page-setup-window.webp'), '')
      fs.writeFileSync(path.join(dir, 'चित्र.webp'), 'hindi')
      fs.writeFileSync(path.join(dir, 'UPPER.WEBP'), 'upper')
      fs.writeFileSync(path.join(dir, 'bad_name.png'), 'underscore')
      fs.writeFileSync(path.join(dir, `${'a'.repeat(200)}.webp`), 'long')
      fs.mkdirSync(path.join(dir, 'storage-settings.webp'))
      fs.writeFileSync(path.join(parentDir, 'outside.webp'), 'no')
      fs.symlinkSync(
        path.join(dir, 'template-gallery.png'),
        path.join(dir, 'git-clone-window.png')
      )

      const lookup = createHelpPictureLookup(dir)
      expect(lookup('template-gallery')).toBe('template-gallery.png')
      expect(lookup('compiler-settings')).toBe('compiler-settings.webp')
      expect(lookup('page-setup-window')).toBeNull()
      expect(lookup('storage-settings')).toBeNull()
      expect(lookup('git-clone-window')).toBeNull()
      expect(lookup('चित्र')).toBeNull()
      expect(lookup('UPPER')).toBeNull()
      expect(lookup('bad_name')).toBeNull()
      expect(lookup('../outside')).toBeNull()
      expect(lookup('__proto__')).toBeNull()
      expect(lookup('constructor')).toBeNull()
      expect(lookup('toString')).toBeNull()
      expect(lookup('')).toBeNull()
      expect(lookup(null)).toBeNull()
      expect(lookup('a'.repeat(10000))).toBeNull()
      expect(lookup('missing')).toBeNull()

      // Random inputs must never throw or resolve outside the folder.
      let seed = 42
      const next = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32
      const chars = 'abcXYZ0123456789-_./\\अआि\0 '
      for (let i = 0; i < 100; i++) {
        let token = ''
        const len = Math.floor(next() * 40)
        for (let j = 0; j < len; j++) {
          token += chars[Math.floor(next() * chars.length)]
        }
        const resolved = lookup(token)
        if (resolved !== null) {
          expect(resolved).toMatch(/^[a-z0-9-]+\.(webp|png)$/)
        }
      }

      const $ = cheerio.load(
        renderHelp(EVERYTHING_ON, { helpPictureFile: lookup })
      )
      const srcs = $('main img')
        .get()
        .map(img => $(img).attr('src'))
        .sort()
      expect(srcs).toEqual([
        '/img/help/compiler-settings.webp',
        '/img/help/template-gallery.png',
      ])

      const missingDirLookup = createHelpPictureLookup(path.join(dir, 'nope'))
      expect(missingDirLookup('template-gallery')).toBeNull()
      const fileAsDirLookup = createHelpPictureLookup(
        path.join(dir, 'template-gallery.png')
      )
      expect(fileAsDirLookup('template-gallery')).toBeNull()
      expect(
        cheerio.load(
          renderHelp(EVERYTHING_ON, { helpPictureFile: missingDirLookup })
        )('main img').length
      ).toBe(0)
      expect(
        cheerio.load(renderHelp(EVERYTHING_ON, { helpPictureFile: null }))(
          'main img'
        ).length
      ).toBe(0)
    } finally {
      fs.rmSync(parentDir, { recursive: true, force: true })
    }
  })

  it('renders only committed help pictures from the real public directory', () => {
    const expectedDir = path.join(repoRoot, 'services/web/public/img/help')
    expect(HELP_PICTURES_DIR).toBe(expectedDir)
    const lookup = createHelpPictureLookup()
    const $ = cheerio.load(
      renderHelp(EVERYTHING_ON, { helpPictureFile: lookup })
    )
    const srcs = $('main img')
      .get()
      .map(img => $(img).attr('src'))
    for (const src of srcs) {
      const filePath = path.join(expectedDir, path.basename(src))
      expect(fs.existsSync(filePath), filePath).toBe(true)
    }
    for (const picture of HELP_PICTURES) {
      expect(srcs).toContain(`/img/help/${picture.name}.webp`)
    }
  })

  it('keeps help figures within the text column on narrow screens and matches button labels', () => {
    const scss = fs.readFileSync(contentScssPath, 'utf8')
    const imgRule = scss.match(/\.help-figure\s*\{[\s\S]*?img\s*\{([^}]+)\}/)
    expect(imgRule?.[1]).toMatch(/max-width:\s*100%/)
    expect(imgRule?.[1]).toMatch(/height:\s*auto/)

    const managedAskAi = renderHelp({
      askAi: { name: 'Helper', managed: { mode: 'local' } },
    })
    expect(managedAskAi).toContain('<strong>Apply replacement</strong>')
    expect(managedAskAi).not.toContain('choose Apply.')

    const gitHtml = renderHelp({ enableGitBridge: true })
    expect(gitHtml).toContain('<strong>Generate token</strong>')
    expect(gitHtml).toContain('<strong>Add another token</strong>')
  })

  it('describes the real reference picker keys', () => {
    const html = renderHelp({})
    expect(html).not.toContain(
      'Search by author, title or year, and press Enter.'
    )
    expect(html).toContain(
      'press the Down arrow to pick a result, and press Enter'
    )
    expect(html).toContain(
      'click a reference and click <strong>Insert</strong>'
    )
  })

  it('uses British spelling for recognised on the help page', () => {
    const html = renderHelp(EVERYTHING_ON)
    expect(html).not.toMatch(/\brecognized\b/i)
    expect(html).toContain('when they are recognised, but not every one is.')
    expect(html).toContain('the LaTeX it recognised and a typeset preview.')
    expect(html).toContain('The recognised LaTeX can be wrong')
  })

  it('labels exported project files with the extension the server sends', () => {
    const en = JSON.parse(
      fs.readFileSync(
        path.join(repoRoot, 'services/web/locales/en.json'),
        'utf8'
      )
    )
    const controller = fs.readFileSync(
      path.join(
        repoRoot,
        'services/web/app/src/Features/Downloads/ProjectDownloadsController.mjs'
      ),
      'utf8'
    )
    const mapBlock = controller.match(
      /const SUPPORTED_CONVERSION_TYPES = new Map\(\[([\s\S]*?)\]\)/
    )
    expect(mapBlock).not.toBeNull()
    const extensions = new Map(
      Array.from(mapBlock[1].matchAll(/\['(\w+)',\s*'(\w+)'\]/g), m => [
        m[1],
        m[2],
      ])
    )
    for (const [type, key] of [
      ['docx', 'export_as_docx'],
      ['markdown', 'export_as_markdown'],
      ['html', 'export_as_html'],
    ]) {
      expect(en[key], key).toContain(`(.${extensions.get(type)})`)
    }
  })

  it.each([
    ['everything off', EVERYTHING_OFF],
    ['no setting at all', {}],
  ])(
    'shows optional pictures only when their section is shown (%s)',
    (_, settings) => {
      const $ = cheerio.load(renderHelp(settings))
      const srcs = $('main img')
        .get()
        .map(img => $(img).attr('src'))
      const expected = ALL_PICTURES.filter(picture => !picture.setting)
        .map(picture => `/img/help/${picture.name}.webp`)
        .sort()

      expect(srcs.sort()).toEqual(expected)
      for (const picture of ALL_PICTURES.filter(item => item.setting)) {
        const singleSettings = setSetting(picture.setting, true)
        if (picture.setting === 'storageQuota.defaultMB') {
          singleSettings.storageQuota.defaultMB = 500
        }
        expect(Boolean(getSetting(singleSettings, picture.setting))).toBe(true)
        const single = cheerio.load(renderHelp(singleSettings))
        const singleSrcs = single('main img')
          .get()
          .map(img => single(img).attr('src'))
        expect(singleSrcs, picture.setting).toContain(
          `/img/help/${picture.name}.webp`
        )
        expect(srcs, picture.setting).not.toContain(
          `/img/help/${picture.name}.webp`
        )
      }
    }
  )
})
