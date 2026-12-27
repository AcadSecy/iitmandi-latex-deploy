import { buildFileList } from '@/features/pdf-preview/util/file-list'
import { postJSON } from '@/infrastructure/fetch-json'
import { CompileResponseData } from '@ol-types/compile'

export type ImportCheck = {
  // unknown: the compile did not run, for instance because the server is busy
  compile: 'success' | 'failure' | 'unknown'
  // set when the document needed another compiler than the project had
  compiler?: string
  missingFonts: string[]
}

const FAILURES = [
  'failure',
  'timedout',
  'validation-problems',
  'project-too-large',
]

const MISSING_FONT = /The font "([^"]+)" cannot be found/

// Compiles a project for the first time, and reads the result and the log.
export async function checkImportedProject(
  projectId: string,
  signal: AbortSignal
): Promise<ImportCheck> {
  let data: CompileResponseData
  try {
    data = await postJSON<CompileResponseData>(
      `/project/${projectId}/compile`,
      {
        body: {
          incrementalCompilesEnabled: true,
        },
        signal,
      }
    )
  } catch {
    return { compile: 'unknown', missingFonts: [] }
  }
  const failed = FAILURES.includes(data.status)
  if (data.status !== 'success' && !failed) {
    return { compile: 'unknown', missingFonts: [] }
  }
  return {
    compile: failed ? 'failure' : 'success',
    compiler: data.engineSwitch?.to,
    missingFonts: await findMissingFonts(data, signal),
  }
}

// XeLaTeX and LuaLaTeX name each font that a document asks for and the server
// does not have. The PDF can still come out, in another font.
async function findMissingFonts(
  data: CompileResponseData,
  signal: AbortSignal
) {
  const logFile = data.outputFiles?.find(file => file.path === 'output.log')
  if (!logFile) return []

  try {
    const { handleLogFiles } =
      await import('@/features/pdf-preview/util/output-files')
    const logFiles = new Map([[logFile.path, { ...logFile }]])
    // Attach the routing settings for the compile that produced the log.
    buildFileList(logFiles, data)
    const { logEntries } = await handleLogFiles(logFiles, data, signal)
    const fonts = logEntries.all.flatMap(
      ({ message }) => message?.match(MISSING_FONT)?.[1] ?? []
    )
    return [...new Set(fonts)]
  } catch {
    return []
  }
}
