import type {
  PdfFileData,
  PdfFileDataList,
} from '@/features/pdf-preview/util/types'

// latexmk runs with -jobname=output, so this is the main file's .bbl
const COMPILED_BBL = 'output.bbl'
// a bibliography per chapter, an index, a glossary or a list of symbols, which
// arXiv does not make either
const COMPILED_LIST = /\.(acr|bbl|gls|ind|nls|sls)$/

export type ArxivBuild = {
  buildId: string
  clsiServerId?: string
  rootDocId?: string
}

/**
 * The files of the latest successful compile that arXiv does not make: the
 * main file's .bbl first, if there is one. The file list is the latest
 * compile's, whatever its result, while the PDF stays from the latest
 * successful one: their builds match only when that is the latest.
 */
export function findCompiledLists(
  pdfFile: Record<string, any> | null | undefined,
  fileList: PdfFileDataList | undefined
): PdfFileData[] {
  if (!pdfFile || pdfFile.partial || !fileList) {
    return []
  }
  const isBbl = (file: PdfFileData) => Number(file.path === COMPILED_BBL)
  return [...fileList.top, ...fileList.other]
    .filter(
      file => file.build === pdfFile.build && COMPILED_LIST.test(file.path)
    )
    .sort((a, b) => isBbl(b) - isBbl(a))
}

/**
 * The compile server that has the file: output file URLs name it.
 */
export function clsiServerIdOf(file: PdfFileData): string | undefined {
  const url = new URL(file.url, window.location.origin)
  return url.searchParams.get('clsiserverid') ?? undefined
}

/**
 * The download URL; without a build, the ZIP has the sources only.
 */
export function arxivDownloadUrl(projectId: string, build?: ArxivBuild) {
  const params = new URLSearchParams()
  if (build) {
    params.set('buildId', build.buildId)
    if (build.clsiServerId) {
      params.set('clsiserverid', build.clsiServerId)
    }
    if (build.rootDocId) {
      params.set('rootDocId', build.rootDocId)
    }
  }
  const query = params.toString()
  return `/project/${projectId}/download/arxiv${query ? `?${query}` : ''}`
}
