import { CompileOutputFile } from '@ol-types/compile'
import {
  isMissingFileInLog,
  unwrapLogLines,
  wasFileOpenedInLog,
} from '@/ide/log-parser/log-text-utils'

const BIBLATEX_LOG_REGEX = /(?:^Package:? biblatex\b|\bbiblatex\.sty\b)/m

/**
 * Keep only .blg files that belong to the current compile. When the main log
 * is unavailable or may have been truncated, keep all of them rather than risk
 * hiding a real bibliography error.
 */
export function selectActiveBlgFiles(
  outputFiles: Map<string, CompileOutputFile>,
  mainLog: string | null,
  maxLogSize: number
): CompileOutputFile[] {
  const blgEntries: Array<[string, CompileOutputFile]> = []

  for (const [filename, file] of outputFiles) {
    if (filename.endsWith('.blg')) {
      blgEntries.push([filename, file])
    }
  }

  if (blgEntries.length === 0) {
    return []
  }

  if (!mainLog || mainLog.length >= maxLogSize) {
    return blgEntries.map(([, file]) => file)
  }

  const unwrapped = unwrapLogLines(mainLog)

  if (unwrapped.includes('biblatex') && BIBLATEX_LOG_REGEX.test(unwrapped)) {
    return blgEntries.map(([, file]) => file)
  }

  if (!unwrapped.includes('.bbl')) {
    return []
  }

  return blgEntries
    .filter(([filename]) => {
      const bblPath = filename.replace(/\.blg$/, '.bbl')
      return (
        wasFileOpenedInLog(unwrapped, bblPath) ||
        isMissingFileInLog(unwrapped, bblPath)
      )
    })
    .map(([, file]) => file)
}
