import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const vitestBin = path.join(
  path.dirname(require.resolve('vitest/package.json')),
  'vitest.mjs'
)

// Paths excluded from backend Vitest runs, with one line of reason each.
// A trailing slash matches a directory prefix; otherwise it matches one file.
const EXCLUDED = [
  {
    path: 'test/unit/src/Subscription/',
    reason:
      'Subscriptions, group invites, and billing are not part of this portal.',
  },
  {
    path: 'test/unit/src/Analytics/',
    reason: 'Upstream analytics are not part of this portal.',
  },
  {
    path: 'test/unit/src/Contact/ContactManager.sequential.test.mjs',
    reason: 'Requires a running MongoDB server; CI has no MongoDB service.',
  },
  {
    path: 'test/unit/src/History/HistoryManager.sequential.test.mjs',
    reason: 'Requires a running MongoDB server; CI has no MongoDB service.',
  },
  {
    path: 'test/unit/src/Security/OneTimeTokenHandler.sequential.test.mjs',
    reason: 'Requires a running MongoDB server; CI has no MongoDB service.',
  },
  {
    path: 'test/unit/src/infrastructure/FeatureUsageRateLimiter.sequential.test.mjs',
    reason: 'Requires a running MongoDB server; CI has no MongoDB service.',
  },
  {
    path: 'test/unit/src/infrastructure/WorkbenchRateLimiter.sequential.test.mjs',
    reason: 'Requires a running MongoDB server; CI has no MongoDB service.',
  },
]

const SKIP_DIRS = new Set(['helpers', 'fixtures'])

function walkTestFiles(dir, results) {
  if (!fs.existsSync(dir)) {
    return
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        walkTestFiles(fullPath, results)
      }
    } else if (entry.isFile() && entry.name.endsWith('.test.mjs')) {
      results.push(path.relative(webDir, fullPath).split(path.sep).join('/'))
    }
  }
}

function discoverFiles() {
  const results = []
  walkTestFiles(path.join(webDir, 'test', 'unit', 'src'), results)
  // Match the module roots configured in vitest.config.js.
  for (const modulesRoot of [
    path.join(webDir, 'modules'),
    path.join(webDir, 'modules', 'authentication'),
  ]) {
    if (!fs.existsSync(modulesRoot)) {
      continue
    }
    for (const entry of fs.readdirSync(modulesRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walkTestFiles(
          path.join(modulesRoot, entry.name, 'test', 'unit'),
          results
        )
      }
    }
  }
  return results.sort()
}

function matchesEntry(file, entry) {
  return entry.path.endsWith('/')
    ? file.startsWith(entry.path)
    : file === entry.path
}

// A worker keeps the modules of all its files in memory, so the files are run
// in groups.
const GROUP_SIZE = 80

function runVitest(label, project, files) {
  console.log(`\n=== ${label} ===`)
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'backend-tests-'))
  const outputFile = path.join(outputDir, 'results.json')
  try {
    const result = spawnSync(
      process.execPath,
      [
        vitestBin,
        'run',
        `--project=${project}`,
        '--reporter=default',
        '--reporter=json',
        `--outputFile.json=${outputFile}`,
        ...files,
      ],
      {
        cwd: webDir,
        env: { ...process.env, REQ_VALIDATION_MODE: 'enforce', TZ: 'UTC' },
        stdio: 'inherit',
      }
    )
    if (result.error || result.signal || result.status !== 0) {
      const { error, signal, status } = result
      console.error(`FAIL ${label}: ${error?.message || signal || status}`)
      return false
    }
    // Vitest can end with 0 when a worker has run out of memory, so count the
    // files that have a result.
    const reported = fs.existsSync(outputFile)
      ? JSON.parse(fs.readFileSync(outputFile, 'utf8')).testResults.map(
          ({ name }) => path.relative(webDir, name).split(path.sep).join('/')
        )
      : []
    const missing = files.filter(file => !reported.includes(file))
    if (missing.length > 0) {
      console.error(`FAIL ${label}: no result for ${missing.join(', ')}`)
      return false
    }
    return true
  } finally {
    fs.rmSync(outputDir, { recursive: true, force: true })
  }
}

function main() {
  const discovered = discoverFiles()
  if (discovered.length === 0) {
    console.error('No backend test files found.')
    process.exit(1)
  }

  const matchedFiles = new Map(EXCLUDED.map(entry => [entry, []]))
  const filesToRun = []

  for (const file of discovered) {
    const match = EXCLUDED.find(entry => matchesEntry(file, entry))
    if (match) {
      matchedFiles.get(match).push(file)
    } else {
      filesToRun.push(file)
    }
  }

  const staleEntries = EXCLUDED.filter(
    entry => matchedFiles.get(entry).length === 0
  )
  if (staleEntries.length > 0) {
    for (const entry of staleEntries) {
      console.error(`Exclusion matched no files: ${entry.path}`)
    }
    process.exit(1)
  }

  if (filesToRun.length === 0) {
    console.error('All backend test files were excluded.')
    process.exit(1)
  }

  const sequentialFiles = filesToRun.filter(file =>
    file.endsWith('.sequential.test.mjs')
  )
  const parallelFiles = filesToRun.filter(
    file => !file.endsWith('.sequential.test.mjs')
  )

  const excludedCount = discovered.length - filesToRun.length
  console.log(
    `Running ${filesToRun.length} backend test files in full (${sequentialFiles.length} Sequential, ${parallelFiles.length} Parallel), ${excludedCount} excluded:`
  )
  for (const entry of EXCLUDED) {
    console.log(
      `  excluded (${matchedFiles.get(entry).length}): ${entry.path} - ${entry.reason}`
    )
  }

  let ok = true
  for (const [project, files] of [
    ['Sequential', sequentialFiles],
    ['Parallel', parallelFiles],
  ]) {
    for (let start = 0; start < files.length; start += GROUP_SIZE) {
      const group = files.slice(start, start + GROUP_SIZE)
      const label = `${project} ${start + 1}-${start + group.length} of ${files.length}`
      ok = runVitest(label, project, group) && ok
    }
  }

  if (!ok) {
    console.error('Backend unit tests failed.')
    process.exit(1)
  }
  console.log(`All ${filesToRun.length} backend test files passed.`)
}

main()
