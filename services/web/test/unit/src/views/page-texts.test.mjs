import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const web = path.join(import.meta.dirname, '../../../..')
const readJson = file => JSON.parse(fs.readFileSync(path.join(web, file)))

// The pages are built with the texts that extracted-translations.json names.
// Any other text shows up as its key, such as "import_projects_title".
describe('texts of the pages', function () {
  it('names every text that the pages use in extracted-translations.json', function () {
    const texts = readJson('locales/en.json')
    const extracted = readJson('frontend/extracted-translations.json')
    const folders = [
      'frontend/js',
      ...fs
        .readdirSync(path.join(web, 'modules'))
        .map(name => `modules/${name}/frontend/js`),
    ].filter(folder => fs.existsSync(path.join(web, folder)))

    const missing = new Set()
    const unknown = new Set()
    for (const folder of folders) {
      for (const file of fs.readdirSync(path.join(web, folder), {
        recursive: true,
      })) {
        if (!/\.(js|jsx|ts|tsx|mjs)$/.test(file)) continue
        const code = fs.readFileSync(path.join(web, folder, file), 'utf8')
        for (const [, key] of code.matchAll(/\bt\('([a-z0-9]+_\w+)'\)/g)) {
          if (!Object.hasOwn(texts, key)) unknown.add(key)
        }
        for (const [, call] of code.matchAll(
          /(?:\bt\(|\bi18nKey=)([^()<>]*)/g
        )) {
          for (const [, key] of call.matchAll(/['"`](\w+)['"`]/g)) {
            if (Object.hasOwn(texts, key) && !Object.hasOwn(extracted, key)) {
              missing.add(key)
            }
          }
        }
      }
    }
    expect([...missing].sort()).to.deep.equal([])
    expect([...unknown].sort()).to.deep.equal([])
  }, 30_000)

  it('activation_token_expired does not promise email', function () {
    const texts = readJson('locales/en.json')
    expect(texts.activation_token_expired).to.equal(
      'Your activation link has expired. Please ask an administrator for a new one.'
    )
  })

  it('invite_resend_limit_hit is grammatical and covers renewing', function () {
    const texts = readJson('locales/en.json')
    expect(texts.invite_resend_limit_hit).to.equal(
      'You’ve reached the limit for resending or renewing this invite. Please try again later.'
    )
  })

  it('an_error_occured_while_restoring_project spells occurred correctly', function () {
    const texts = readJson('locales/en.json')
    expect(texts.an_error_occured_while_restoring_project).to.equal(
      'An error occurred while restoring the project'
    )
  })

  it('import_projects_existing uses ticked and untick consistently', function () {
    const texts = readJson('locales/en.json')
    expect(texts.import_projects_existing).to.equal(
      'You already have projects with the names below. Ticked projects are skipped by name. Untick a project to import it as a second copy.'
    )
  })
})
