const EVENT = 'file-tree.expand-folder'

/** Open a folder of the file tree, so that what was just added to it shows. */
export function expandFolder(folderId: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: { folderId } }))
}

export function onExpandFolder(folderId: string, callback: () => void) {
  const listener = (event: Event) => {
    if (
      (event as CustomEvent<{ folderId: string }>).detail.folderId === folderId
    ) {
      callback()
    }
  }
  window.addEventListener(EVENT, listener)
  return () => window.removeEventListener(EVENT, listener)
}
