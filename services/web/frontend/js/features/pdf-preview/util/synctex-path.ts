// If the root file is folder/main.tex, then synctex sees the path as folder/./main.tex
export function synctexFilePath(path: string, rootDocDirname: string | null) {
  if (rootDocDirname && path.startsWith(`${rootDocDirname}/`)) {
    return `${rootDocDirname}/.${path.slice(rootDocDirname.length)}`
  }
  return path
}
