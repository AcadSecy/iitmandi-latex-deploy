// Names longer than this are cut in the middle, so the start of the name and
// its extension both stay visible next to the Recompile button.
export const MAX_COMPILE_FILE_NAME_LENGTH = 24

export function shortenFileName(
  name: string,
  maxLength: number = MAX_COMPILE_FILE_NAME_LENGTH
) {
  if (name.length <= maxLength) {
    return name
  }
  const kept = maxLength - 1 // one character for the ellipsis
  const end = Math.floor(kept / 2)
  return `${name.slice(0, kept - end)}…${name.slice(name.length - end)}`
}

export function fileBaseName(path: string) {
  return path.slice(path.lastIndexOf('/') + 1)
}

// The file a chapter compile reads: \include adds ".tex", and its path starts
// at the main document's folder because latexmk runs with -cd.
export function chapterFilePath(rootDocPath: string, chapter: string) {
  const folder = rootDocPath.slice(0, rootDocPath.lastIndexOf('/') + 1)
  return `${folder}${chapter}.tex`
}
