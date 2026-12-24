import { execFileSync } from 'node:child_process'
import Path from 'node:path'
import { describe, expect, it } from 'vitest'

const WEB_ROOT = Path.resolve(import.meta.dirname, '../../../../..')
const REPO_ROOT = Path.resolve(WEB_ROOT, '../..')

function loadWordImportState(env) {
  const script = `
    const path = require('node:path');
    const Settings = require(path.resolve('config/settings.defaults.js'));
    console.log(JSON.stringify({ enableWordImport: Settings.enableWordImport }));
  `
  const out = execFileSync(process.execPath, ['-e', script], {
    cwd: WEB_ROOT,
    env: {
      PATH: process.env.PATH,
      NODE_OPTIONS: `--require ${REPO_ROOT}/.pnp.cjs --import ${REPO_ROOT}/.pnp.register.mjs`,
      ...env,
    },
    encoding: 'utf8',
  })
  return JSON.parse(out.trim().split('\n').pop())
}

describe('Word import settings', function () {
  it('stays off when ENABLE_WORD_IMPORT is not true', function () {
    expect(loadWordImportState({ SANDBOXED_COMPILES: 'true' })).to.deep.equal({
      enableWordImport: false,
    })
    expect(
      loadWordImportState({
        ENABLE_WORD_IMPORT: 'false',
        SANDBOXED_COMPILES: 'true',
      })
    ).to.deep.equal({
      enableWordImport: false,
    })
  })

  it('stays off when SANDBOXED_COMPILES is not true', function () {
    expect(loadWordImportState({ ENABLE_WORD_IMPORT: 'true' })).to.deep.equal({
      enableWordImport: false,
    })
    expect(
      loadWordImportState({
        ENABLE_WORD_IMPORT: 'true',
        SANDBOXED_COMPILES: 'false',
      })
    ).to.deep.equal({
      enableWordImport: false,
    })
  })

  it('turns on only when both ENABLE_WORD_IMPORT and SANDBOXED_COMPILES are true', function () {
    expect(
      loadWordImportState({
        ENABLE_WORD_IMPORT: 'true',
        SANDBOXED_COMPILES: 'true',
      })
    ).to.deep.equal({
      enableWordImport: true,
    })
  })
})
