// Compile containers that stay up between two compiles of a project.
//
// Starting a container costs Docker dozens of confirmed disk writes: about half
// a second each time, and several seconds when many people compile at once,
// because the writes wait for each other. Running a command in a container that
// is already up costs a tenth of that and writes nothing.
//
// Such a container belongs to one project and one user, like the containers
// that are started for each compile, and has the same limits: a command run in
// it gets the capabilities, seccomp profile and resource limits of the
// container. Its first process does nothing. Each compile runs in a shell that,
// when the compile has ended, ends every other process in the container and
// empties its temporary folders, so that the next compile starts as in a new
// container. Only TeX's font cache stays (TEXMFVAR), unless it is large; it
// saves LuaLaTeX some seconds.
//
// It is killed when a compile in it was stopped, ran out of memory or lost its
// shell to a signal, when nobody has compiled for a while, and when too many are up.

import fs from 'node:fs/promises'
import Settings from '@overleaf/settings'
import GracefulStop from './GracefulStop.js'

export const LABEL = 'latex.warm-compile-container'

// Where the shell of the running compile notes its process number, for the stop
// script (GracefulStop.js). /tmp is a memory file system of the container.
const SHELL_FILE = '/tmp/.compile-shell'

// TeX's cache holds some 10 MB for each font that LuaLaTeX uses. It takes up
// memory for as long as the container is up.
const CACHE_FOLDER = '/var/lib/overleaf/tmp'
const MAX_CACHE_MB = 100

// The first process of a container cannot be killed from inside, and has to
// collect the processes that others leave behind, so it is a shell that waits.
export const KEEPER = [
  'sh',
  '-c',
  'while :; do sleep 3600 & wait; done',
  'keep-warm',
]

// The kernel counts at once what it ended because the memory ran out. Docker
// learns of it a moment later, perhaps after the compile has been answered.
const OUT_OF_MEMORY = '[compile container: out of memory]'

// Takes the note of the script below off the end of a compile's output.
// Returns whether it was there.
export function takeOutOfMemoryNote(output) {
  const note = `${OUT_OF_MEMORY}\n`
  if (!output.stderr?.endsWith(note)) {
    return false
  }
  output.stderr = output.stderr.slice(0, -note.length)
  return true
}

// kill(-1) reaches every process except the first one and the caller, and no
// process can fork its way out of it.
const COMPILE_SCRIPT = [
  `echo $$ > ${SHELL_FILE}`,
  '"$@"',
  'code=$?',
  'kill -9 -1 2>/dev/null',
  'events=/sys/fs/cgroup/memory.events',
  `if [ -r $events ]; then while read -r name count; do [ "$name" = oom_kill ] && [ "$count" -gt 0 ] && echo '${OUT_OF_MEMORY}' >&2; done < $events; fi`,
  'find /tmp /dev/shm -mindepth 1 -delete 2>/dev/null',
  `[ -d ${CACHE_FOLDER} ] && [ "$(du -sm ${CACHE_FOLDER} 2>/dev/null | cut -f1)" -gt ${MAX_CACHE_MB} ] && find ${CACHE_FOLDER} -mindepth 1 -delete 2>/dev/null`,
  'exit $code',
].join('\n')

export function compileCommand(command) {
  return ['sh', '-c', COMPILE_SCRIPT, 'compile', ...command]
}

export function stopCommand(stopScript) {
  return [
    'sh',
    '-c',
    `STOP_SHELL=$(cat ${SHELL_FILE} 2>/dev/null)\nkill -0 "$STOP_SHELL" 2>/dev/null || exit ${GracefulStop.NOTHING_TO_STOP}\n${stopScript}`,
  ]
}

// How many containers may be up at once; 0 starts one for each compile
export function maxContainers() {
  return Settings.clsi?.docker?.warmContainers ?? 0
}

export function maxIdleMs() {
  return Settings.clsi?.docker?.warmContainerIdleTime ?? 15 * 60 * 1000
}

// Only this service's own containers: others may use the same Docker daemon
export function labelValue() {
  return Settings.path?.sandboxedCompilesHostDirCompiles ?? ''
}

// Whether a run with these options can use such a container: compiles can,
// helpers that see the project read-only or remove their container cannot.
export function canStayWarm(options, volumes) {
  return (
    maxContainers() > 0 &&
    !options.HostConfig?.AutoRemove &&
    Object.values(volumes).every(target => target.endsWith(':rw'))
  )
}

// The options of the container, without what belongs to one compile
export function containerOptions(options) {
  return {
    ...options,
    Cmd: KEEPER,
    WorkingDir: '/compile',
    Labels: { ...options.Labels, [LABEL]: labelValue() },
  }
}

// Tells a folder from another one made later under the same name
export async function directoryId(directory) {
  try {
    const { ino, birthtimeNs } = await fs.stat(directory, { bigint: true })
    return `${ino}-${birthtimeNs}`
  } catch {
    return null
  }
}

const startedWith = new Map()

export function markStarted(name, directory) {
  startedWith.set(name, directory)
}

// Whether the container was started, by this process, with the folder that is
// there now
export async function hasDirectory(name, directory) {
  const started = startedWith.get(name)
  return started != null && started === (await directoryId(directory))
}

const lastUsed = new Map()

export function markUsed(name, now = Date.now()) {
  lastUsed.set(name, now)
}

// Which of the containers that are up should go: those that nobody has used for
// a while, then the ones used longest ago until the number is right. One that
// this process has not seen yet (it was restarted) counts as used just now.
export function selectIdle(names, isBusy, now = Date.now()) {
  const up = new Set(names)
  for (const name of lastUsed.keys()) {
    if (!up.has(name) && !isBusy(name)) {
      lastUsed.delete(name)
      startedWith.delete(name)
    }
  }
  for (const name of names) {
    if (!lastUsed.has(name)) {
      lastUsed.set(name, now)
    }
  }
  const idle = names
    .filter(name => !isBusy(name))
    .sort((a, b) => lastUsed.get(a) - lastUsed.get(b))
  const tooMany = Math.max(0, names.length - maxContainers())
  return idle.filter(
    (name, i) => i < tooMany || now - lastUsed.get(name) >= maxIdleMs()
  )
}
