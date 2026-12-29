import { debugConsole } from '@/utils/debugging'
import LatexLogParser, {
  LatexLogEntry,
  LatexParserOptions,
  ParseResult,
} from '../log-parser/latex-log-parser'
import { enhanceParsedLogs } from './HumanReadableLogsEnhancements'
import ruleset from './HumanReadableLogsRules'

export default {
  parse(rawLog: string | ParseResult, options: LatexParserOptions) {
    const parsedLogEntries =
      typeof rawLog === 'string'
        ? new LatexLogParser(rawLog, options).parse()
        : rawLog

    const seenErrorTypes: Record<string, boolean> = {} // keep track of types of errors seen

    for (const entry of parsedLogEntries.all) {
      const ruleDetails = ruleset.find(rule =>
        rule.regexToMatch.test(entry.message)
      )

      if (ruleDetails) {
        if (ruleDetails.ruleId) {
          entry.ruleId = ruleDetails.ruleId
        }

        if (ruleDetails.newMessage) {
          entry.message = entry.message.replace(
            ruleDetails.regexToMatch,
            ruleDetails.newMessage
          )
        }

        if (ruleDetails.contentRegex) {
          if (entry.content != null) {
            const match = entry.content.match(ruleDetails.contentRegex)
            if (match) {
              entry.contentDetails = match.slice(1)
            }
          }
        }

        if (entry.contentDetails && ruleDetails.improvedTitle) {
          const message = ruleDetails.improvedTitle(
            entry.message,
            entry.contentDetails
          )

          if (Array.isArray(message)) {
            entry.message = message[0]
            // removing the messageComponent, as the markup possible in it was causing crashes when
            //  attempting to broadcast it in the detach-context (cant structuredClone an html node)
            // see https://github.com/overleaf/internal/discussions/15031 for context
            // entry.messageComponent = message[1]
          } else {
            entry.message = message
          }
        }

        if (entry.contentDetails && ruleDetails.highlightCommand) {
          entry.command = ruleDetails.highlightCommand(entry.contentDetails)
        }

        // suppress any entries that are known to cascade from previous error types
        if (ruleDetails.cascadesFrom) {
          for (const type of ruleDetails.cascadesFrom) {
            if (seenErrorTypes[type]) {
              entry.suppressed = true
            }
          }
        }

        // record the types of errors seen
        if (ruleDetails.types) {
          for (const type of ruleDetails.types) {
            seenErrorTypes[type] = true
          }
        }
      }
    }

    groupUnicodeErrors(parsedLogEntries.errors)

    // filter out the suppressed errors (from the array entries in parsedLogEntries)
    for (const type of ['errors', 'warnings', 'typesetting'] as const) {
      const errors = parsedLogEntries[type]
      if (Array.isArray(errors) && errors.length > 0) {
        parsedLogEntries[type] = Array.from(errors).filter(
          err => !err.suppressed
        )
      }
    }
    promoteMissingFileWarnings(parsedLogEntries)
    try {
      enhanceParsedLogs(parsedLogEntries, rawLog)
    } catch (error) {
      debugConsole.error(error) // the entries are readable without it
    }

    return parsedLogEntries
  },
}

const UNICODE_ERROR = /^LaTeX Error: Unicode character (\S+) \(U\+[0-9A-F]+\)/
const UNICODE_EXAMPLES = 3

// pdfLaTeX reports every letter of, say, a Hindi sentence as its own error.
// Show one error per line of the document, naming the first few letters.
function groupUnicodeErrors(errors: LatexLogEntry[]) {
  const groups = new Map<string, { first: LatexLogEntry; chars: Set<string> }>()
  for (const error of errors) {
    const char = error.message.match(UNICODE_ERROR)?.[1]
    if (!char) continue
    const key = `${error.file}\n${error.line}`
    const group = groups.get(key)
    if (group) {
      group.chars.add(char)
      if (error.ruleId === 'hint_unicode_character') {
        group.first.ruleId = 'hint_unicode_character'
      }
      error.suppressed = true
    } else {
      groups.set(key, { first: error, chars: new Set([char]) })
    }
  }
  for (const { first, chars } of groups.values()) {
    if (chars.size === 1) continue
    const shown = [...chars].slice(0, UNICODE_EXAMPLES).join(', ')
    const more = chars.size - UNICODE_EXAMPLES
    first.message = `LaTeX Error: Unicode characters ${shown}${
      more > 0 ? ` and ${more} more` : ''
    } are not set up for use with LaTeX`
  }
}

const MISSING_FILE_WARNING = /^File `.+' not found/
const MISSING_FILE_FALLOUT =
  /^(Unable to load picture or PDF file|The picture .+ cannot be read|Package graphic[sx] Error: Division by 0)/i

// XeTeX only warns about a missing image, then fails with errors that hide
// the cause. Show the warning as the error in place of the errors it caused
// on the same line; other errors keep their place and order.
function promoteMissingFileWarnings(parsedLogEntries: ParseResult) {
  const promoted: LatexLogEntry[] = []
  for (const warning of parsedLogEntries.warnings) {
    if (!MISSING_FILE_WARNING.test(warning.message)) continue
    const isFallout = (error: LatexLogEntry) =>
      MISSING_FILE_FALLOUT.test(error.message) &&
      error.file === warning.file &&
      error.line === warning.line
    const first = parsedLogEntries.errors.findIndex(isFallout)
    if (first === -1) continue
    warning.level = 'error'
    promoted.push(warning)
    parsedLogEntries.errors = parsedLogEntries.errors.flatMap((error, index) =>
      index === first ? [warning] : isFallout(error) ? [] : [error]
    )
  }
  parsedLogEntries.warnings = parsedLogEntries.warnings.filter(
    warning => !promoted.includes(warning)
  )
}
