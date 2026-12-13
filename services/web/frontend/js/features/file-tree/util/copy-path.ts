import type { ProjectCompiler } from '../../../../../types/project-settings'

// the kinds of file \includegraphics can include
const FIGURE_EXTENSIONS = ['pdf', 'png', 'jpg', 'jpeg', 'eps']

export const isFigureFile = (name: string) => {
  const dot = name.lastIndexOf('.')
  return (
    dot > 0 && FIGURE_EXTENSIONS.includes(name.slice(dot + 1).toLowerCase())
  )
}

// The extensions the graphics driver of each compiler tries, in this order,
// when \includegraphics is given a name without one. Only the ones every
// version of the driver tries are listed: any other extension is kept.
const PDF_EXTENSIONS = [
  '.pdf',
  '.png',
  '.jpg',
  '.jpeg',
  '.PDF',
  '.PNG',
  '.JPG',
  '.JPEG',
]
const EXTENSIONS_FOUND_WITHOUT: Record<ProjectCompiler, string[]> = {
  pdflatex: PDF_EXTENSIONS,
  lualatex: PDF_EXTENSIONS,
  xelatex: ['.pdf', '.eps', '.png', '.jpg', '.jpeg'],
  latex: ['.eps'],
}

/**
 * The path to give \includegraphics for a file: without its extension when
 * LaTeX finds the file without it, otherwise the full path.
 *
 * @param path the file's path from the project root
 * @param siblingNames the names of everything in the file's folder
 * @param compiler the project's compiler
 */
export const graphicsPath = (
  path: string,
  siblingNames: string[],
  compiler: ProjectCompiler = 'pdflatex'
) => {
  const dot = path.lastIndexOf('.')
  const slash = path.lastIndexOf('/')
  if (dot <= slash + 1) {
    // no extension, or a name that starts with a dot
    return path
  }

  const withoutExtension = path.slice(0, dot)
  const extension = path.slice(dot)
  const name = path.slice(slash + 1)
  const baseName = withoutExtension.slice(slash + 1)

  if (!(EXTENSIONS_FOUND_WITHOUT[compiler] ?? []).includes(extension)) {
    return path
  }

  // LaTeX can mistake another dot, in the name or a folder name, for the
  // start of the extension, and a space can end the name
  if (/[.\s]/.test(withoutExtension)) {
    return path
  }

  // another file with the same name before the extension could be found
  // instead, so the extension is what tells them apart
  const hasNamesake = siblingNames.some(
    other =>
      other !== name && (other === baseName || other.startsWith(`${baseName}.`))
  )
  if (hasNamesake) {
    return path
  }

  return withoutExtension
}

/** A line that includes the file as a figure as wide as the text */
export const figureLine = (graphicsPath: string) =>
  `\\includegraphics[width=\\linewidth]{${graphicsPath}}`

/**
 * Writes the text to the clipboard. Resolves to false when the browser has
 * no clipboard access (for example on a page served without HTTPS) or
 * refuses it, so that the text can be shown for the user to copy.
 */
export const writeToClipboard = async (text: string) => {
  if (!navigator.clipboard?.writeText) {
    return false
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}
