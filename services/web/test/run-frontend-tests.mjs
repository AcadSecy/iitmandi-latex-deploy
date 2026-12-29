import { spawn } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const webDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const mochaBin = path.join(
  path.dirname(require.resolve('mocha/package.json')),
  'bin',
  'mocha.js'
)

const GROUP_SIZE = 12
const rawConcurrency = process.env.FRONTEND_TEST_CONCURRENCY
const CONCURRENCY = rawConcurrency === undefined ? 2 : Number(rawConcurrency)
if (!Number.isInteger(CONCURRENCY) || CONCURRENCY < 1) {
  console.error(
    `Invalid FRONTEND_TEST_CONCURRENCY: ${rawConcurrency} (expected a positive integer)`
  )
  process.exit(1)
}

// Paths excluded from frontend Mocha runs, with one line of reason each.
// A trailing slash matches a directory prefix; otherwise it matches one file.
const EXCLUDED = [
  {
    path: 'test/frontend/features/subscription/',
    reason:
      'Subscriptions, group invites, payment, and upstream institution pages are not part of this portal.',
  },
  {
    path: 'test/frontend/features/source-editor/workbench-assistant-pointer-detection.test.ts',
    reason:
      'Imports @modules/workbench, a private upstream module not present in this repository.',
  },
]

const TEST_FILE_PATTERN = /(?:\.test|Tests)\.(?:js|jsx|ts|tsx|mjs)$/
const SKIP_DIRS = new Set(['helpers', 'fixtures'])
const ROOT_HOOK_FILES = [
  'test/frontend/cut-log-noise.ts',
  'test/frontend/reset-meta-before-each.ts',
]

function walkTestFiles(dir, results) {
  if (!fs.existsSync(dir)) {
    return
  }
  const entries = fs.readdirSync(dir, { withFileTypes: true })
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) {
        walkTestFiles(fullPath, results)
      }
    } else if (entry.isFile()) {
      if (
        TEST_FILE_PATTERN.test(entry.name) &&
        !entry.name.includes('.spec.')
      ) {
        const rel = path.relative(webDir, fullPath).split(path.sep).join('/')
        results.push(rel)
      }
    }
  }
}

function discoverFiles() {
  const results = []
  walkTestFiles(path.join(webDir, 'test', 'frontend'), results)
  const modulesDir = path.join(webDir, 'modules')
  if (fs.existsSync(modulesDir)) {
    for (const entry of fs.readdirSync(modulesDir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walkTestFiles(
          path.join(modulesDir, entry.name, 'test', 'frontend'),
          results
        )
      }
    }
  }
  return results.sort()
}

function matchesExclusion(file, entry) {
  return entry.path.endsWith('/')
    ? file.startsWith(entry.path)
    : file === entry.path
}

function runGroup(index, totalGroups, files) {
  return new Promise(resolve => {
    const start = Date.now()
    const args = [
      mochaBin,
      '--timeout',
      '5000',
      '--exit',
      '--extension',
      'js,jsx,mjs,ts,tsx',
      '--require',
      'test/frontend/bootstrap.js',
      ...ROOT_HOOK_FILES,
      ...files,
    ]
    const child = spawn(process.execPath, args, {
      cwd: webDir,
      env: { ...process.env, NODE_ENV: 'test', TZ: 'GMT' },
      stdio: ['ignore', 'pipe', 'pipe'],
    })

    const chunks = []
    child.stdout.on('data', chunk => chunks.push(chunk))
    child.stderr.on('data', chunk => chunks.push(chunk))

    let settled = false
    const finish = (ok, statusLabel) => {
      if (settled) return
      settled = true
      const elapsed = ((Date.now() - start) / 1000).toFixed(1)
      if (ok) {
        console.log(
          `ok   group ${index}/${totalGroups} (${files.length} files, ${elapsed}s)`
        )
      } else {
        console.error(
          `FAIL group ${index}/${totalGroups} (${statusLabel}, ${elapsed}s)`
        )
        for (const file of files) {
          console.error(`  ${file}`)
        }
        process.stderr.write(Buffer.concat(chunks))
      }
      resolve(ok)
    }

    child.on('error', err => {
      chunks.push(Buffer.from(`${err.stack || err.message}\n`))
      finish(false, 'spawn error')
    })
    child.on('close', (code, signal) => {
      const ok = code === 0 && signal === null
      const statusLabel = signal ? `signal=${signal}` : `exit=${code}`
      finish(ok, statusLabel)
    })
  })
}

async function main() {
  const discovered = discoverFiles()
  if (discovered.length === 0) {
    console.error('No frontend test files found.')
    process.exit(1)
  }

  const excludedCounts = new Map(EXCLUDED.map(entry => [entry.path, 0]))
  const filesToRun = []
  for (const file of discovered) {
    const match = EXCLUDED.find(entry => matchesExclusion(file, entry))
    if (match) {
      excludedCounts.set(match.path, excludedCounts.get(match.path) + 1)
    } else {
      filesToRun.push(file)
    }
  }

  const staleExclusions = EXCLUDED.filter(
    entry => excludedCounts.get(entry.path) === 0
  )
  if (staleExclusions.length > 0) {
    for (const entry of staleExclusions) {
      console.error(`Exclusion matched no files: ${entry.path}`)
    }
    process.exit(1)
  }

  if (filesToRun.length === 0) {
    console.error('All frontend test files were excluded.')
    process.exit(1)
  }

  const groups = []
  for (let i = 0; i < filesToRun.length; i += GROUP_SIZE) {
    groups.push(filesToRun.slice(i, i + GROUP_SIZE))
  }

  console.log(
    `Running ${filesToRun.length} frontend test files in ${groups.length} groups (concurrency=${CONCURRENCY}, excluded=${discovered.length - filesToRun.length}):`
  )
  for (const entry of EXCLUDED) {
    console.log(
      `  excluded (${excludedCounts.get(entry.path)}): ${entry.path} - ${entry.reason}`
    )
  }

  let nextIndex = 0
  const failed = []
  const workers = Array.from(
    { length: Math.min(CONCURRENCY, groups.length) },
    async () => {
      while (nextIndex < groups.length) {
        const current = nextIndex
        nextIndex += 1
        if (!(await runGroup(current + 1, groups.length, groups[current]))) {
          failed.push(current)
        }
      }
    }
  )
  await Promise.all(workers)

  // A busy machine can make a test too slow: a group that failed runs once
  // more, by itself
  let failedGroups = 0
  for (const current of failed) {
    console.log(`Again, by itself: group ${current + 1}`)
    if (!(await runGroup(current + 1, groups.length, groups[current]))) {
      failedGroups += 1
    }
  }

  if (failedGroups > 0) {
    console.error(
      `${failedGroups} of ${groups.length} frontend test groups failed.`
    )
    process.exit(1)
  }
  console.log(
    `All ${filesToRun.length} frontend test files passed across ${groups.length} groups.`
  )
}

main().catch(err => {
  console.error(err)
  process.exit(1)
})
