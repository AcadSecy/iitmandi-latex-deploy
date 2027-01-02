import type { Folder } from '../../../../types/folder'

const CAN_READ = /\.(?:xlsx|xlsm|ods|csv|tsv)$/i

/** The paths of the files in the project that hold cells */
export function sheetFiles(root: Folder | undefined): string[] {
  const paths: string[] = []
  const visit = (folder: Folder, prefix: string) => {
    for (const { name } of [...folder.docs, ...folder.fileRefs]) {
      if (CAN_READ.test(name)) paths.push(prefix + name)
    }
    for (const child of folder.folders) visit(child, `${prefix}${child.name}/`)
  }
  if (root) visit(root, '')
  return paths.sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
}
