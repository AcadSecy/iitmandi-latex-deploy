import { expect } from 'chai'
import { moveInTree } from '@/features/file-tree/util/mutate-in-tree'
import { findInTree } from '@/features/file-tree/util/find-in-tree'

function makeTree() {
  return {
    _id: 'root-id',
    name: 'rootFolder',
    docs: [{ _id: 'doc-1', name: 'main.tex' }],
    fileRefs: [],
    folders: [
      {
        _id: 'folder-a',
        name: 'a',
        docs: [{ _id: 'doc-a', name: 'a.tex' }],
        fileRefs: [],
        folders: [
          {
            _id: 'folder-b',
            name: 'b',
            docs: [{ _id: 'doc-b', name: 'b.tex' }],
            fileRefs: [],
            folders: [],
          },
        ],
      },
    ],
  }
}

describe('moveInTree', function () {
  it('keeps the entity when the destination folder no longer exists', function () {
    const tree = makeTree()
    const next = moveInTree(tree, 'doc-1', 'deleted-folder')

    const doc = findInTree(next, 'doc-1')
    expect(doc).to.exist
    expect(doc?.parentFolderId).to.equal('root-id')
  })

  it('keeps both folders when the target folder is inside the moved folder', function () {
    const tree = makeTree()
    const next = moveInTree(tree, 'folder-a', 'folder-b')

    expect(findInTree(next, 'folder-a')).to.exist
    expect(findInTree(next, 'folder-b')).to.exist
    expect(findInTree(next, 'doc-a')).to.exist
    expect(findInTree(next, 'doc-b')).to.exist
  })

  it('still moves an entity to an existing folder or root', function () {
    const tree = makeTree()
    const movedToSub = moveInTree(tree, 'doc-1', 'folder-b')
    expect(findInTree(movedToSub, 'doc-1')?.parentFolderId).to.equal('folder-b')

    const movedToRoot = moveInTree(movedToSub, 'doc-1', 'root-id')
    expect(findInTree(movedToRoot, 'doc-1')?.parentFolderId).to.equal('root-id')
  })

  it('returns the tree unchanged when the entity was already deleted', function () {
    const tree = makeTree()
    const next = moveInTree(tree, 'deleted-doc', 'folder-a')

    expect(next).to.equal(tree)
  })
})
