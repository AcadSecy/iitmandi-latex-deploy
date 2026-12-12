import { expect } from 'chai'
import {
  entityIds,
  filterFolder,
  normalizeFilter,
} from '@/features/file-tree/util/filter-tree'
import { Folder } from '../../../../../types/folder'

const doc = (name: string) => ({ _id: `doc-${name}`, name })
const file = (name: string) => ({ _id: `file-${name}`, name, hash: 'h' })
const folder = (
  name: string,
  contents: Partial<Pick<Folder, 'docs' | 'folders' | 'fileRefs'>> = {}
): Folder => ({
  _id: `folder-${name}`,
  name,
  docs: [],
  folders: [],
  fileRefs: [],
  ...contents,
})

const tree = folder('root', {
  docs: [doc('main.tex'), doc('refs.bib')],
  fileRefs: [file('logo.png')],
  folders: [
    folder('chapters', {
      docs: [doc('introduction.tex'), doc('methods.tex')],
      folders: [folder('appendix', { docs: [doc('proofs.tex')] })],
    }),
    folder('figures', { fileRefs: [file('plot.pdf'), file('setup.png')] }),
  ],
})

const names = (f: Folder | null): unknown =>
  f && {
    name: f.name,
    docs: f.docs.map(d => d.name),
    files: f.fileRefs.map(d => d.name),
    folders: f.folders.map(names),
  }

describe('filterFolder', function () {
  it('returns the tree unchanged without a filter', function () {
    expect(filterFolder(tree, '')).to.equal(tree)
  })

  it('keeps matching files and the folders that contain them', function () {
    expect(names(filterFolder(tree, normalizeFilter(' PNG ')))).to.deep.equal({
      name: 'root',
      docs: [],
      files: ['logo.png'],
      folders: [
        { name: 'figures', docs: [], files: ['setup.png'], folders: [] },
      ],
    })
  })

  it('finds files in nested folders', function () {
    expect(names(filterFolder(tree, 'proof'))).to.deep.equal({
      name: 'root',
      docs: [],
      files: [],
      folders: [
        {
          name: 'chapters',
          docs: [],
          files: [],
          folders: [
            { name: 'appendix', docs: ['proofs.tex'], files: [], folders: [] },
          ],
        },
      ],
    })
  })

  it('keeps everything in a folder whose name matches', function () {
    const filtered = filterFolder(tree, 'chapter')
    expect(filtered?.folders).to.have.length(1)
    expect(filtered?.folders[0]).to.equal(tree.folders[0])
  })

  it('returns null when nothing matches', function () {
    expect(filterFolder(tree, 'thesis')).to.equal(null)
  })
})

describe('entityIds', function () {
  it('lists every folder, doc and file id', function () {
    const ids = entityIds(tree)
    expect(ids.has('folder-root')).to.equal(true)
    expect(ids.has('doc-proofs.tex')).to.equal(true)
    expect(ids.has('file-setup.png')).to.equal(true)
    expect(ids.size).to.equal(12)
  })
})
