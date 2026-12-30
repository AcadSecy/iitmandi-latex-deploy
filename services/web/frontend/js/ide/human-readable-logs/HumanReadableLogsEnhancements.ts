import { LatexLogEntry, ParseResult } from '../log-parser/latex-log-parser'
import {
  escapeRegExp,
  FILE_LINE_ERROR_REGEX,
  getBasename,
  getFileStackAtLine,
  isTexDistroFile,
  stripLogPathPrefix,
  unwrapLogLines,
  wasFileOpenedInLog,
} from '../log-parser/log-text-utils'
import { findClosestPackageOrClass } from './HumanReadableLogsPackageSuggestions'

const MAX_REASON_LENGTH = 140
const MAX_CYCLE_LENGTH = 120
const EMERGENCY_STOP_LOOKBACK_LINES = 25

const GLOSSARY_MISSING_FILE_REGEX =
  /(?:^|[\s)'\]])No file ((?:[^\s()]+\/)?[^\s()]+\.(?:gls|acr|sbl|ntn|gls-abr|acr-abr))\.(?=\s|$)/gm
const NOMENCL_MISSING_FILE_REGEX =
  /(?:^|[\s)'\]])No file ((?:[^\s()]+\/)?[^\s()]+\.nls)\.(?=\s|$)/gm
const GLOSSARY_OPENED_FILE_REGEX =
  /\((?:[^()\n]*\/)?([^\s()/]+\.(?:gls|acr|sbl|ntn|gls-abr|acr-abr))(?=[\s)\]]|$)/
const GLOSSARY_NOT_PRINTED_WARNING_REGEX =
  /^Package glossaries(?:-extra)? Warning: No \\printglossary or \\printglossaries found/

const MISSING_INCLUDE_TEX_REGEX =
  /(?:^|[\s)'\]])No file ((?:\.\/)?(?:[^\s()]+\/)?[^\s()]+\.tex)\.(?=\s|$)/g
// what packages say about files, and text of the document in messages on boxes
const NOT_A_MISSING_INCLUDE = /\b(?:Info|Warning): |^\\[A-Z]|\\hbox|\\vbox/
const PACKAGE_OR_CLASS_NOT_FOUND_REGEX =
  /File `([^'/\\]+)\.(sty|cls)' not found/
const LISTINGS_LANG_UNDEFINED_REGEX =
  /^Package Listings [Ee]rror: language (.+?) undefined/i

const EMERGENCY_STOP_REGEX = /^Emergency stop\.?$/
const ABORT_REASON_REGEX = /^\*\*\*\s*\(([^)\n]+)\)/m
const ERROR_LINE_AFTER_REGEX = /^! ?(?!\s*==>)(?!Emergency stop\.)(.+)$/m

const UNKNOWN_OPTION_REGEX =
  /^LaTeX Error: Unknown option `([^']+)' for (package|class) `([^']+)'\.?/
const L3_UNKNOWN_KEY_REGEX =
  /^LaTeX Error: The key '([^/']+)\/([^']+)' is unknown/
const KEYVAL_UNDEFINED_REGEX = /^Package keyval Error: ([^ ]+) undefined\.?/
const XKEYVAL_UNDEFINED_REGEX = /^Package xkeyval Error: `([^']+)' undefined\b/
const PACKAGE_OPTION_ERROR_REGEX =
  /^Package ([^ ]+) Error: (?:Unknown option `([^']+)'|.*\boption `([^']+)' (?:is )?(?:unknown|undefined|invalid|not (?:recognized|supported)))/i
const DOC_OPTION_COMMAND_LINE_REGEX =
  /^l\.(\d+)\s+.*\\(?:usepackage|RequirePackage|documentclass|LoadClass|PassOptionsToPackage|PassOptionsToClass)\b/m

const OPTION_HELPER_PACKAGES = new Set([
  'keyval',
  'xkeyval',
  'kvoptions',
  'kvsetkeys',
  'l3keys2e',
])

const RECURSIVE_INPUT_REGEX =
  /^TeX capacity exceeded, sorry \[text input levels=(\d+)\]\.?/

const MISSING_END_FRAME_REGEX =
  /File ended while scanning use of \\(?:beamer@collect@@body|frame)(?![a-zA-Z@])/
const MISSING_END_FRAME_BEAMER_BODY_REGEX =
  /File ended while scanning use of \\beamer@collect@@body(?![a-zA-Z@])/
const NON_BEAMER_DOCUMENT_CLASS_REGEX = /Document Class:\s+(?!beamer\b)/i
const BEAMER_CLASS_OR_PACKAGE_REGEX =
  /\bbeamer(?:\.cls|article\.sty)\b|beamer@/i
const VERBATIM_RUNAWAY_REGEX =
  /File ended while scanning use of \\@s?xverbatim(?![a-zA-Z@])/

type OptionErrorMatch = {
  kind: 'package' | 'class'
  name: string
  option: string
  isAlwaysOptionError: boolean
}

type LogFileNode = {
  path: string
  files: LogFileNode[]
}

export function enhanceParsedLogs(
  parsedLogEntries: ParseResult,
  rawLog: string | ParseResult
): void {
  const unwrapped = typeof rawLog === 'string' ? unwrapLogLines(rawLog) : ''
  const logLines = unwrapped ? unwrapped.split('\n') : []

  redirectPackageOptionErrors(parsedLogEntries, logLines)
  refineStudentErrors(parsedLogEntries, logLines)
  clarifyRecursiveInputErrors(parsedLogEntries, logLines)
  clarifyFileEndedErrors(parsedLogEntries, unwrapped)
  clarifyEmergencyStops(parsedLogEntries, logLines)
  addMissingGlossaryWarnings(parsedLogEntries, unwrapped)
  addMissingIncludeErrors(parsedLogEntries, logLines, unwrapped)
}

function refineStudentErrors(
  parsedLogEntries: ParseResult,
  logLines: string[]
): void {
  const removed = new Set<LatexLogEntry>()
  const errors = parsedLogEntries.errors
  let cursor = 0
  const stackState = { fileStack: [] as string[], openParens: 0, lineIndex: 0 }
  for (let i = 0; i < errors.length; i++) {
    const entry = errors[i]
    if (removed.has(entry)) continue
    if (entry.ruleId === 'hint_package_or_class_not_found') {
      const m = entry.message.match(PACKAGE_OR_CLASS_NOT_FOUND_REGEX)
      if (m) {
        const ext = m[2] as 'sty' | 'cls'
        const suggestion = findClosestPackageOrClass(m[1], ext)
        entry.contentDetails = suggestion
          ? [m[1], ext, suggestion]
          : [m[1], ext]
      }
    } else if (entry.ruleId === 'hint_fontspec_requires_xetex_or_luatex') {
      if (isTexDistroFile(entry.file)) {
        const idx = findEntryLineIndex(logLines, entry, cursor)
        if (idx !== -1) cursor = idx + 1
        const stack =
          idx !== -1 ? getFileStackAtLine(logLines, idx, stackState) : []
        const { docFile } = findDocumentParentAndPackage(
          stack,
          entry.file,
          parsedLogEntries.files
        )
        if (docFile) {
          entry.file = docFile
          entry.line = null
        }
      }
      entry.contentDetails = ['fontspec']
      if (
        errors[i + 1] &&
        EMERGENCY_STOP_REGEX.test((errors[i + 1].message ?? '').trim())
      ) {
        removed.add(errors[i + 1])
      }
    } else if (
      entry.ruleId === 'hint_listings_unknown_language' &&
      /Couldn't load requested language/.test(entry.message)
    ) {
      const next = errors[i + 1]
      const lang = next?.message.match(LISTINGS_LANG_UNDEFINED_REGEX)?.[1]
      if (lang && next.file === entry.file && next.line === entry.line) {
        entry.message = `Package Listings Error: language '${lang}' could not be loaded`
        removed.add(next)
      }
    }
  }
  if (removed.size > 0) {
    parsedLogEntries.errors = errors.filter(e => !removed.has(e))
    parsedLogEntries.all = parsedLogEntries.all.filter(e => !removed.has(e))
  }
}

function addMissingIncludeErrors(
  parsedLogEntries: ParseResult,
  logLines: string[],
  unwrapped: string
): void {
  if (!unwrapped.includes('No file ')) return
  const seen = new Set<string>()
  const stackState = { fileStack: [] as string[], openParens: 0, lineIndex: 0 }
  for (let i = 0; i < logLines.length; i++) {
    const line = logLines[i]
    if (!line.includes('No file ') || NOT_A_MISSING_INCLUDE.test(line)) continue
    MISSING_INCLUDE_TEX_REGEX.lastIndex = 0
    let match: RegExpExecArray | null
    while ((match = MISSING_INCLUDE_TEX_REGEX.exec(line)) !== null) {
      const file = match[1]
      if (seen.has(file) || wasFileOpenedInLog(unwrapped, file)) continue
      seen.add(file)
      const docFile = [...getFileStackAtLine(logLines, i, stackState)]
        .reverse()
        .find(f => !isTexDistroFile(f))
      const entry: LatexLogEntry = {
        line: null,
        file: docFile,
        level: 'error',
        ruleId: 'hint_missing_include_file',
        message: `Included file \`${file}' not found`,
        content: line,
        raw: line,
        contentDetails: [file],
      }
      parsedLogEntries.errors.push(entry)
      parsedLogEntries.all.push(entry)
    }
  }
}

function clarifyFileEndedErrors(
  parsedLogEntries: ParseResult,
  unwrapped: string
): void {
  const isNonBeamerLog =
    NON_BEAMER_DOCUMENT_CLASS_REGEX.test(unwrapped) &&
    !BEAMER_CLASS_OR_PACKAGE_REGEX.test(unwrapped)
  const missingEndFrameRegex = isNonBeamerLog
    ? MISSING_END_FRAME_BEAMER_BODY_REGEX
    : MISSING_END_FRAME_REGEX
  for (const entry of parsedLogEntries.errors) {
    if (
      entry.ruleId !== 'hint_runaway' &&
      entry.ruleId !== 'hint_file_ended_while_scanning'
    ) {
      continue
    }
    const text = `${entry.message ?? ''}\n${entry.content ?? ''}`
    if (missingEndFrameRegex.test(text)) {
      entry.ruleId = 'hint_missing_end_frame'
      if (entry.message === 'Runaway argument?') {
        entry.message = 'Missing \\end{frame} (runaway argument)'
      }
    } else if (VERBATIM_RUNAWAY_REGEX.test(text)) {
      entry.ruleId = 'hint_verbatim_runaway'
      if (entry.message === 'Runaway argument?') {
        entry.message =
          'Unclosed verbatim environment (or missing [fragile] in Beamer)'
      }
    }
  }
}

function truncateText(text: string, maxLength: number): string {
  const collapsed = text.replace(/\s+/g, ' ').trim()
  if (collapsed.length <= maxLength) return collapsed
  return collapsed.slice(0, maxLength - 1).trimEnd() + '…'
}

function firstRawLine(entry: LatexLogEntry): string {
  const raw = entry.raw ?? ''
  const newline = raw.indexOf('\n')
  return (newline === -1 ? raw : raw.slice(0, newline)).trim()
}

function findEntryLineIndex(
  logLines: string[],
  entry: LatexLogEntry,
  searchFrom: number
): number {
  if (logLines.length === 0) return -1
  const target = firstRawLine(entry)
  if (!target) return -1

  for (let i = searchFrom; i < logLines.length; i++) {
    if (logLines[i].trim() === target) {
      return i
    }
  }
  for (let i = 0; i < searchFrom; i++) {
    if (logLines[i].trim() === target) {
      return i
    }
  }
  return -1
}

function findParentInFileTree(
  nodes: LogFileNode[],
  targetFile: string
): string | null {
  const parents = new Set<string>()
  function walk(list: LogFileNode[], parent: string | null) {
    for (const node of list) {
      if (node.path === targetFile && parent) {
        parents.add(parent)
      }
      walk(node.files, node.path)
    }
  }
  walk(nodes, null)
  return parents.size === 1 ? [...parents][0] : null
}

function findDocumentParentAndPackage(
  fileStack: string[],
  entryFile: string | undefined,
  filesTree: LogFileNode[]
): { docFile: string | null; packageName: string | null } {
  const effectiveStack = [...fileStack]
  if (
    entryFile &&
    (effectiveStack.length === 0 ||
      effectiveStack[effectiveStack.length - 1] !== entryFile)
  ) {
    effectiveStack.push(entryFile)
  }

  let docFile: string | null = null
  let packageName: string | null = null

  for (let i = effectiveStack.length - 1; i >= 0; i--) {
    const candidate = effectiveStack[i]
    if (!isTexDistroFile(candidate)) {
      if (i === effectiveStack.length - 1 && entryFile === candidate) {
        // Entry itself is a non-distro file (e.g. a local .sty file)
        continue
      }
      docFile = candidate
      break
    }
    const base = getBasename(candidate).replace(/\.(?:sty|cls)$/i, '')
    if (
      !OPTION_HELPER_PACKAGES.has(base) &&
      /\.(?:sty|cls)$/i.test(candidate)
    ) {
      packageName = base
    }
  }

  if (!docFile && entryFile) {
    const treeParent = findParentInFileTree(filesTree, entryFile)
    if (treeParent && !isTexDistroFile(treeParent)) {
      docFile = treeParent
    }
  }

  return { docFile, packageName }
}

function matchOptionError(
  entry: LatexLogEntry,
  inDistroFile: boolean
): OptionErrorMatch | null {
  const message = entry.message ?? ''

  const unknownMatch = message.match(UNKNOWN_OPTION_REGEX)
  if (unknownMatch) {
    return {
      option: unknownMatch[1],
      kind: unknownMatch[2] === 'class' ? 'class' : 'package',
      name: unknownMatch[3],
      isAlwaysOptionError: true,
    }
  }

  if (!inDistroFile) {
    return null
  }

  const l3Match = message.match(L3_UNKNOWN_KEY_REGEX)
  if (l3Match) {
    return {
      kind: 'package',
      name: l3Match[1],
      option: l3Match[2],
      isAlwaysOptionError: false,
    }
  }

  const keyvalMatch = message.match(KEYVAL_UNDEFINED_REGEX)
  if (keyvalMatch) {
    return {
      kind: 'package',
      name: '',
      option: keyvalMatch[1],
      isAlwaysOptionError: false,
    }
  }

  const xkeyvalMatch = message.match(XKEYVAL_UNDEFINED_REGEX)
  if (xkeyvalMatch) {
    return {
      kind: 'package',
      name: '',
      option: xkeyvalMatch[1],
      isAlwaysOptionError: false,
    }
  }

  const pkgOptionMatch = message.match(PACKAGE_OPTION_ERROR_REGEX)
  if (pkgOptionMatch) {
    const option = pkgOptionMatch[2] || pkgOptionMatch[3]
    if (option) {
      return {
        kind: 'package',
        name: pkgOptionMatch[1],
        option,
        isAlwaysOptionError: false,
      }
    }
  }

  return null
}

function redirectPackageOptionErrors(
  parsedLogEntries: ParseResult,
  logLines: string[]
): void {
  let cursor = 0
  const stackState = { fileStack: [] as string[], openParens: 0, lineIndex: 0 }
  for (const entry of parsedLogEntries.errors) {
    const inDistroFile = isTexDistroFile(entry.file)
    const optionMatch = matchOptionError(entry, inDistroFile)
    if (!optionMatch) continue

    const entryLineIdx = findEntryLineIndex(logLines, entry, cursor)
    if (entryLineIdx !== -1) {
      cursor = entryLineIdx + 1
    }

    const fileStack =
      entryLineIdx !== -1
        ? getFileStackAtLine(logLines, entryLineIdx, stackState)
        : []
    const { docFile, packageName } = findDocumentParentAndPackage(
      fileStack,
      entry.file,
      parsedLogEntries.files
    )

    const resolvedName = optionMatch.name || packageName || ''
    const isClass = optionMatch.kind === 'class'

    entry.ruleId = isClass
      ? 'hint_unknown_class_option'
      : 'hint_unknown_package_option'

    if (resolvedName) {
      entry.contentDetails = [optionMatch.option, resolvedName]
      entry.message = `Unknown option '${optionMatch.option}' for ${
        isClass ? 'class' : 'package'
      } '${resolvedName}'`
    } else {
      entry.contentDetails = [optionMatch.option]
      entry.message = `Unknown option '${optionMatch.option}'`
    }

    const entryBase = entry.file ? getBasename(entry.file).toLowerCase() : ''
    const matchesTargetFile =
      Boolean(resolvedName) &&
      entryBase === `${resolvedName.toLowerCase()}.${isClass ? 'cls' : 'sty'}`

    const shouldRedirect =
      inDistroFile || (optionMatch.isAlwaysOptionError && matchesTargetFile)

    if (shouldRedirect && docFile) {
      entry.file = docFile
      const docLineMatch = (entry.content ?? '').match(
        DOC_OPTION_COMMAND_LINE_REGEX
      )
      entry.line = docLineMatch ? parseInt(docLineMatch[1], 10) : null
    }
  }
}

function findInputCycle(fileStack: string[]): string[] | null {
  const normalized = fileStack.map(f => stripLogPathPrefix(f))
  for (let end = normalized.length - 1; end >= 1; end--) {
    if (isTexDistroFile(fileStack[end])) continue
    const target = normalized[end]
    for (let start = end - 1; start >= 0; start--) {
      if (normalized[start] === target) {
        return normalized.slice(start, end + 1)
      }
    }
  }
  return null
}

function clarifyRecursiveInputErrors(
  parsedLogEntries: ParseResult,
  logLines: string[]
): void {
  let cursor = 0
  const stackState = { fileStack: [] as string[], openParens: 0, lineIndex: 0 }
  for (const entry of parsedLogEntries.errors) {
    const match = (entry.message ?? '').match(RECURSIVE_INPUT_REGEX)
    if (!match) continue

    const entryLineIdx = findEntryLineIndex(logLines, entry, cursor)
    if (entryLineIdx !== -1) {
      cursor = entryLineIdx + 1
    }

    const fileStack =
      entryLineIdx !== -1
        ? getFileStackAtLine(logLines, entryLineIdx, stackState)
        : []
    const cycle = findInputCycle(fileStack)

    entry.ruleId = 'hint_recursive_input'

    if (cycle && cycle.length === 2) {
      const name = truncateText(cycle[0], MAX_CYCLE_LENGTH)
      entry.message = `File includes itself: ${name}`
      entry.contentDetails = [name, match[1]]
    } else if (cycle && cycle.length > 2) {
      const chain = truncateText(cycle.join(' -> '), MAX_CYCLE_LENGTH)
      entry.message = `Files include each other in a loop: ${chain}`
      entry.contentDetails = [chain, match[1]]
    } else {
      entry.message = 'A file includes itself (TeX input nesting limit reached)'
      entry.contentDetails = ['', match[1]]
    }
  }
}

function findPrecedingErrorReason(
  logLines: string[],
  emergencyLineIdx: number
): string | null {
  if (emergencyLineIdx <= 0) return null
  const start = Math.max(0, emergencyLineIdx - EMERGENCY_STOP_LOOKBACK_LINES)
  for (let i = emergencyLineIdx - 1; i >= start; i--) {
    const line = logLines[i].trim()
    if (!line) continue
    if (/^! ?Emergency stop\.?$/.test(line)) {
      break
    }
    if (line.startsWith('!')) {
      const cleaned = line.replace(/^! ?/, '').trim()
      if (!cleaned || cleaned.startsWith('==>')) continue
      return cleaned
    }
    const fileLineMatch = line.match(FILE_LINE_ERROR_REGEX)
    if (fileLineMatch) {
      const cleaned = fileLineMatch[3].trim()
      if (cleaned && !EMERGENCY_STOP_REGEX.test(cleaned)) {
        return cleaned
      }
    }
  }
  return null
}

function cleanEmergencyReason(reason: string): string {
  return truncateText(
    reason.replace(/^LaTeX Error:\s*/i, ''),
    MAX_REASON_LENGTH
  )
}

function clarifyEmergencyStops(
  parsedLogEntries: ParseResult,
  logLines: string[]
): void {
  let cursor = 0
  const errors = parsedLogEntries.errors

  for (let i = 0; i < errors.length; i++) {
    const entry = errors[i]
    if (!EMERGENCY_STOP_REGEX.test((entry.message ?? '').trim())) continue

    const entryLineIdx = findEntryLineIndex(logLines, entry, cursor)
    if (entryLineIdx !== -1) {
      cursor = entryLineIdx + 1
    }

    const content = entry.content ?? ''
    const abortReason = content.match(ABORT_REASON_REGEX)?.[1]?.trim() ?? null
    const afterReason =
      content.match(ERROR_LINE_AFTER_REGEX)?.[1]?.trim() ?? null

    const prevError = i > 0 ? errors[i - 1] : null
    const prevRawError = findPrecedingErrorReason(logLines, entryLineIdx)
    const prevEntryIsUsable =
      prevError &&
      !EMERGENCY_STOP_REGEX.test((prevError.message ?? '').trim()) &&
      !/^Runaway argument\??$/.test((prevError.message ?? '').trim())

    let precedingReason: string | null = null
    if (prevRawError) {
      const prevEntryFirstLine = prevError
        ? firstRawLine(prevError).replace(/^! ?/, '').trim()
        : ''
      const prevFileLineMatch = prevError
        ? firstRawLine(prevError).match(FILE_LINE_ERROR_REGEX)
        : null
      const matchesPrevEntry =
        prevEntryIsUsable &&
        (prevEntryFirstLine === prevRawError ||
          prevFileLineMatch?.[3]?.trim() === prevRawError)
      precedingReason = matchesPrevEntry ? prevError.message : prevRawError
    } else if (logLines.length === 0 && prevEntryIsUsable) {
      precedingReason = prevError.message
    }

    const noLegalEnd = Boolean(
      abortReason && /no legal \\end found/i.test(abortReason)
    )
    const cannotRead = Boolean(
      abortReason && /cannot \\read from terminal/i.test(abortReason)
    )

    if (noLegalEnd && abortReason) {
      entry.ruleId = 'hint_emergency_stop_no_legal_end'
      entry.message = `Emergency stop: ${truncateText(abortReason, MAX_REASON_LENGTH)}`
      continue
    }

    const chosenReason = precedingReason || afterReason || null

    if (cannotRead) {
      entry.ruleId = 'hint_emergency_stop_cannot_read'
      const displayReason = chosenReason
        ? cleanEmergencyReason(chosenReason)
        : truncateText(abortReason!, MAX_REASON_LENGTH)
      entry.message = `Emergency stop: ${displayReason}`
    } else if (chosenReason) {
      entry.ruleId = 'hint_emergency_stop'
      entry.message = `Emergency stop: ${cleanEmergencyReason(chosenReason)}`
    } else if (abortReason) {
      entry.ruleId = 'hint_emergency_stop'
      entry.message = `Emergency stop: ${truncateText(abortReason, MAX_REASON_LENGTH)}`
    } else {
      entry.ruleId = 'hint_emergency_stop'
      continue
    }

    if (
      precedingReason &&
      entry.line == null &&
      prevError?.line != null &&
      (!entry.file ||
        (prevError.file != null &&
          stripLogPathPrefix(prevError.file) ===
            stripLogPathPrefix(entry.file)))
    ) {
      entry.line = prevError.line
    }
  }
}

function findMissingFiles(unwrapped: string, regex: RegExp): string[] {
  const missing: string[] = []
  const seen = new Set<string>()
  regex.lastIndex = 0
  let match: RegExpExecArray | null
  while ((match = regex.exec(unwrapped)) !== null) {
    const file = match[1]
    if (seen.has(file)) continue
    seen.add(file)
    if (!wasFileOpenedInLog(unwrapped, file)) {
      missing.push(file)
    }
  }
  return missing
}

function addMissingGlossaryWarnings(
  parsedLogEntries: ParseResult,
  unwrapped: string
): void {
  const missingGlossaryFiles = unwrapped
    ? findMissingFiles(unwrapped, GLOSSARY_MISSING_FILE_REGEX)
    : []
  const missingNomenclFiles = unwrapped
    ? findMissingFiles(unwrapped, NOMENCL_MISSING_FILE_REGEX)
    : []
  const notPrintedWarnings = parsedLogEntries.warnings.filter(warning =>
    GLOSSARY_NOT_PRINTED_WARNING_REGEX.test(warning.message ?? '')
  )

  const hasMissingFiles =
    missingGlossaryFiles.length > 0 || missingNomenclFiles.length > 0

  if (hasMissingFiles) {
    const suppressedSet = new Set(notPrintedWarnings)
    if (suppressedSet.size > 0) {
      parsedLogEntries.warnings = parsedLogEntries.warnings.filter(
        w => !suppressedSet.has(w)
      )
      parsedLogEntries.all = parsedLogEntries.all.filter(
        e => !suppressedSet.has(e)
      )
    }

    const hasGlossary = missingGlossaryFiles.length > 0
    const hasNomencl = missingNomenclFiles.length > 0
    const ruleId =
      hasGlossary && hasNomencl
        ? 'hint_glossary_and_nomenclature_left_out'
        : hasGlossary
          ? 'hint_glossary_list_left_out'
          : 'hint_nomenclature_list_left_out'
    const message =
      hasGlossary && hasNomencl
        ? 'Glossary and nomenclature lists were left out of the PDF'
        : hasGlossary
          ? 'Glossary list was left out of the PDF'
          : 'Nomenclature list was left out of the PDF'

    const rawLines = [
      ...missingGlossaryFiles.map(file => `No file ${file}.`),
      ...missingNomenclFiles.map(file => `No file ${file}.`),
      ...notPrintedWarnings.map(warning => warning.raw),
    ]
    const raw = rawLines.join('\n')

    const entry: LatexLogEntry = {
      line: null,
      file: undefined,
      level: 'warning',
      ruleId,
      message,
      content: raw,
      raw,
    }
    parsedLogEntries.warnings.push(entry)
    parsedLogEntries.all.push(entry)
    return
  }

  if (notPrintedWarnings.length > 0) {
    const glossaryWasOpened =
      unwrapped && GLOSSARY_OPENED_FILE_REGEX.test(unwrapped)
    if (glossaryWasOpened) return

    const first = notPrintedWarnings[0]
    first.ruleId = 'hint_glossaries_not_printed'
    first.message = 'Glossary list was left out of the PDF'
    first.content = first.content || first.raw
    if (isTexDistroFile(first.file)) {
      first.file = undefined
    }
    first.line = null

    if (notPrintedWarnings.length > 1) {
      const extras = new Set(notPrintedWarnings.slice(1))
      parsedLogEntries.warnings = parsedLogEntries.warnings.filter(
        w => !extras.has(w)
      )
      parsedLogEntries.all = parsedLogEntries.all.filter(e => !extras.has(e))
    }
  }
}

function stripLatexComment(line: string): string {
  for (let i = 0; i < line.length; i++) {
    if (line[i] === '%') {
      let backslashes = 0
      for (let j = i - 1; j >= 0 && line[j] === '\\'; j--) {
        backslashes++
      }
      if (backslashes % 2 === 0) {
        return line.slice(0, i)
      }
    }
  }
  return line
}

type OptionCommandBlock = {
  command: string
  startLine: number
  options: string
  target: string
}

function parseOptionCommandBlocks(source: string): OptionCommandBlock[] {
  const normalized = source.replace(/(\r\n)|\r/g, '\n')
  const lines = normalized.split('\n').map(stripLatexComment)
  const blocks: OptionCommandBlock[] = []
  const cmdRegex =
    /\\(usepackage|RequirePackage|documentclass|LoadClass|PassOptionsToPackage|PassOptionsToClass)\b/g

  // Build line-start offsets once so we can map character index back to 1-based line numbers
  const lineOffsets: number[] = [0]
  const joined = lines.join('\n')
  for (let i = 0; i < lines.length - 1; i++) {
    lineOffsets.push(lineOffsets[i] + lines[i].length + 1)
  }

  function offsetToLine(offset: number): number {
    let lo = 0
    let hi = lineOffsets.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (lineOffsets[mid] <= offset) {
        lo = mid
      } else {
        hi = mid - 1
      }
    }
    return lo + 1
  }

  function skipWs(pos: number): number {
    while (pos < joined.length && /\s/.test(joined[pos])) pos++
    return pos
  }

  function readDelimited(
    pos: number,
    open: string,
    close: string
  ): [string, number] | null {
    if (joined[pos] !== open) return null
    let depth = 0
    for (let i = pos; i < joined.length; i++) {
      if (joined[i] === open) depth++
      else if (joined[i] === close) {
        depth--
        if (depth === 0) {
          return [joined.slice(pos + 1, i), i + 1]
        }
      }
    }
    return null
  }

  let match: RegExpExecArray | null
  while ((match = cmdRegex.exec(joined)) !== null) {
    // Skip escaped literal backslashes such as "\\usepackage"
    let backslashes = 0
    for (let j = match.index - 1; j >= 0 && joined[j] === '\\'; j--) {
      backslashes++
    }
    if (backslashes % 2 === 1) continue

    const command = match[1]
    const startLine = offsetToLine(match.index)
    let pos = skipWs(match.index + match[0].length)

    if (
      command === 'PassOptionsToPackage' ||
      command === 'PassOptionsToClass'
    ) {
      const opts = readDelimited(pos, '{', '}')
      if (!opts) continue
      pos = skipWs(opts[1])
      const target = readDelimited(pos, '{', '}')
      if (!target) continue
      blocks.push({ command, startLine, options: opts[0], target: target[0] })
    } else {
      let options = ''
      if (joined[pos] === '[') {
        const opts = readDelimited(pos, '[', ']')
        if (!opts) continue
        options = opts[0]
        pos = skipWs(opts[1])
      }
      const target = readDelimited(pos, '{', '}')
      if (!target) continue
      blocks.push({ command, startLine, options, target: target[0] })
    }
  }

  return blocks
}

function targetIncludesName(targetList: string, name: string): boolean {
  return targetList
    .split(',')
    .map(item => item.trim())
    .includes(name)
}

function optionsIncludeName(options: string, option: string): boolean {
  if (!options || !option) return false
  const exactPattern = new RegExp(
    `(?:^|[,\\s])${escapeRegExp(option).replace(/=/g, '\\s*=\\s*')}(?=[,\\s=]|$)`
  )
  if (exactPattern.test(options)) {
    return true
  }
  const eqIndex = option.indexOf('=')
  if (eqIndex !== -1) {
    const key = option.slice(0, eqIndex).trim()
    if (key) {
      const keyPattern = new RegExp(
        `(?:^|[,\\s])${escapeRegExp(key)}(?=[,\\s=]|$)`
      )
      return keyPattern.test(options)
    }
  }
  return false
}

export function findPackageOptionLine(
  entry: Pick<LatexLogEntry, 'ruleId' | 'contentDetails'> & {
    line?: LatexLogEntry['line']
  },
  source: string
): number | null {
  if (!source || entry.line != null) return null
  const isPackage = entry.ruleId === 'hint_unknown_package_option'
  const isClass = entry.ruleId === 'hint_unknown_class_option'
  if (!isPackage && !isClass) return null

  const option = entry.contentDetails?.[0] ?? ''
  const name = entry.contentDetails?.[1] ?? ''
  if (!option && !name) return null

  const blocks = parseOptionCommandBlocks(source)
  const targetCommands = isClass
    ? new Set(['documentclass', 'LoadClass', 'PassOptionsToClass'])
    : new Set(['usepackage', 'RequirePackage', 'PassOptionsToPackage'])
  const classCommands = new Set([
    'documentclass',
    'LoadClass',
    'PassOptionsToClass',
  ])

  const matchingTarget = name
    ? blocks.filter(
        b => targetCommands.has(b.command) && targetIncludesName(b.target, name)
      )
    : blocks.filter(b => targetCommands.has(b.command))

  if (option) {
    const exactMatch = matchingTarget.find(b =>
      optionsIncludeName(b.options, option)
    )
    if (exactMatch) return exactMatch.startLine

    if (isPackage) {
      const globalMatch = blocks.find(
        b =>
          classCommands.has(b.command) && optionsIncludeName(b.options, option)
      )
      if (globalMatch) return globalMatch.startLine
    }
  }

  if (name && matchingTarget.length === 1) {
    return matchingTarget[0].startLine
  }

  return null
}

export function findPackageOrClassLine(
  entry: Pick<LatexLogEntry, 'ruleId' | 'contentDetails'>,
  source: string
): number | null {
  if (!source) return null
  const isMissing = entry.ruleId === 'hint_package_or_class_not_found'
  const isFontspec = entry.ruleId === 'hint_fontspec_requires_xetex_or_luatex'
  if (!isMissing && !isFontspec) return null
  const name = entry.contentDetails?.[0] ?? (isFontspec ? 'fontspec' : '')
  const cmds =
    isMissing && entry.contentDetails?.[1] === 'cls'
      ? ['documentclass', 'LoadClass']
      : ['usepackage', 'RequirePackage']
  if (!name) return null
  const matching = parseOptionCommandBlocks(source).filter(
    b => cmds.includes(b.command) && targetIncludesName(b.target, name)
  )
  return matching.length === 1 ? matching[0].startLine : null
}

export function findIncludeLine(
  entry: Pick<LatexLogEntry, 'ruleId' | 'contentDetails'> & {
    line?: LatexLogEntry['line']
  },
  source: string
): number | null {
  if (
    !source ||
    entry.line != null ||
    entry.ruleId !== 'hint_missing_include_file'
  )
    return null
  const rawName = (entry.contentDetails?.[0] ?? '')
    .replace(/^\.\//, '')
    .replace(/\.tex$/, '')
  if (!rawName) return null
  const pattern = new RegExp(
    `\\\\include(?![a-zA-Z@])\\s*\\{\\s*(?:\\.\\/)?${escapeRegExp(rawName)}(?:\\.tex)?\\s*\\}`
  )
  const lines = source.replace(/(\r\n)|\r/g, '\n').split('\n')
  const found: number[] = []
  for (let i = 0; i < lines.length; i++) {
    const clean = stripLatexComment(lines[i])
    const m = clean.match(pattern)
    if (!m || m.index === undefined) continue
    let bs = 0
    for (let j = m.index - 1; j >= 0 && clean[j] === '\\'; j--) bs++
    if (bs % 2 === 0) found.push(i + 1)
  }
  return found.length === 1 ? found[0] : null
}
