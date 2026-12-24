import { expect } from 'chai'
import {
  collectAllProjectPaths,
  collectEntityPathChanges,
  findFileReferences,
} from '../../../../../frontend/js/features/file-tree/util/find-file-references'
import type { Folder } from '../../../../../types/folder'

describe('findFileReferences', function () {
  it('finds \\input, \\include, and \\subfile with or without .tex extension', function () {
    const docs = [
      {
        docId: 'main',
        path: 'main.tex',
        content: '\\input{chapters/intro}\n\\include{chapters/body.tex}',
      },
      {
        docId: 'alt',
        path: 'alt.tex',
        content: '\\subfile{chapters/intro.tex}',
      },
      {
        docId: 'bare',
        path: 'bare.tex',
        content: 'Some text\n\\input chapters/intro\nMore text',
      },
    ]

    const matches = findFileReferences(
      docs,
      [
        {
          oldPath: 'chapters/intro.tex',
          newPath: 'chapters/background.tex',
        },
      ],
      { rootDocId: 'main' }
    )

    expect(matches).to.deep.equal([
      {
        docId: 'main',
        path: 'main.tex',
        line: 1,
        oldPath: 'chapters/intro.tex',
        newPath: 'chapters/background.tex',
      },
      {
        docId: 'alt',
        path: 'alt.tex',
        line: 1,
        oldPath: 'chapters/intro.tex',
        newPath: 'chapters/background.tex',
      },
      {
        docId: 'bare',
        path: 'bare.tex',
        line: 2,
        oldPath: 'chapters/intro.tex',
        newPath: 'chapters/background.tex',
      },
    ])
  })

  it('finds \\includegraphics with options, star, and omitted extensions', function () {
    const docs = [
      {
        docId: 'main',
        path: 'main.tex',
        content:
          'line 1\nline 2\n\\includegraphics*[width=0.5\\linewidth, height={2cm}]{./figures/plot}\n',
      },
    ]

    const matches = findFileReferences(docs, [
      { oldPath: 'figures/plot.png', newPath: 'images/plot.png' },
    ])

    expect(matches).to.deep.equal([
      {
        docId: 'main',
        path: 'main.tex',
        line: 3,
        oldPath: 'figures/plot.png',
        newPath: 'images/plot.png',
      },
    ])
  })

  it('finds \\bibliography entries in a comma-separated list and \\addbibresource', function () {
    const docs = [
      {
        docId: 'a',
        path: 'a.tex',
        content: '\\bibliography{other, refs}',
      },
      {
        docId: 'b',
        path: 'b.tex',
        content: '\\addbibresource[location=local]{refs.bib}',
      },
      {
        docId: 'c',
        path: 'c.tex',
        content: '\\addbibresource{refs}',
      },
    ]

    const matches = findFileReferences(docs, [
      { oldPath: 'refs.bib', newPath: 'sources.bib' },
    ])

    expect(matches.map(m => m.docId)).to.deep.equal(['a', 'b'])
  })

  it('ignores comments, escaped commands, command prefixes, and macros', function () {
    const docs = [
      {
        docId: 'main',
        path: 'main.tex',
        content: [
          '% \\input{old.tex}',
          'foo \\\\% \\input{old.tex}',
          '\\\\input{old.tex}',
          '\\inputextra{old.tex}',
          '\\input{\\dir/old.tex}',
          '\\input{#1}',
          '100\\% \\input{old.tex}',
        ].join('\n'),
      },
    ]

    const matches = findFileReferences(docs, [
      { oldPath: 'old.tex', newPath: 'new.tex' },
    ])

    expect(matches).to.deep.equal([
      {
        docId: 'main',
        path: 'main.tex',
        line: 7,
        oldPath: 'old.tex',
        newPath: 'new.tex',
      },
    ])
  })

  it('resolves relative paths with Kpathsea root-first precedence', function () {
    const docs = [
      {
        docId: 'nested',
        path: 'chapters/a.tex',
        content: '\\input{b}',
      },
    ]

    const bothExist = new Set(['b.tex', 'chapters/a.tex', 'chapters/b.tex'])
    expect(
      findFileReferences(
        docs,
        [{ oldPath: 'chapters/b.tex', newPath: 'chapters/b2.tex' }],
        { allProjectPaths: bothExist }
      )
    ).to.deep.equal([])

    const onlySiblingExists = new Set(['chapters/a.tex', 'chapters/b.tex'])
    expect(
      findFileReferences(
        docs,
        [{ oldPath: 'chapters/b.tex', newPath: 'chapters/b2.tex' }],
        { allProjectPaths: onlySiblingExists }
      )
    ).to.deep.equal([
      {
        docId: 'nested',
        path: 'chapters/a.tex',
        line: 1,
        oldPath: 'chapters/b.tex',
        newPath: 'chapters/b2.tex',
      },
    ])
  })

  it('skips .bib files and returns only the first matching line per document', function () {
    const docs = [
      {
        docId: 'bib',
        path: 'refs.bib',
        content: '@misc{a, note = "\\input{old}"}',
      },
      {
        docId: 'doc',
        path: 'doc.tex',
        content: '\\input{old}\n\\input{old}\n',
      },
    ]

    const matches = findFileReferences(docs, [
      { oldPath: 'old.tex', newPath: 'new.tex' },
    ])

    expect(matches).to.have.lengthOf(1)
    expect(matches[0].docId).to.equal('doc')
    expect(matches[0].line).to.equal(1)
  })

  it('puts the main document first', function () {
    const docs = [
      { docId: 'a', path: 'a.tex', content: '\\input{old}' },
      { docId: 'z', path: 'z.tex', content: '\\input{old}' },
    ]

    const matches = findFileReferences(
      docs,
      [{ oldPath: 'old.tex', newPath: 'new.tex' }],
      { rootDocId: 'z' }
    )

    expect(matches.map(m => m.docId)).to.deep.equal(['z', 'a'])
  })

  it('collects descendant paths for a renamed or moved folder', function () {
    const tree: Folder = {
      _id: 'root',
      name: 'root',
      docs: [{ _id: 'main', name: 'main.tex' }],
      fileRefs: [],
      folders: [
        {
          _id: 'ch',
          name: 'chapters',
          docs: [{ _id: 'ch1', name: 'ch1.tex' }],
          fileRefs: [
            {
              _id: 'fig',
              name: 'fig.png',
              hash: 'abc',
              created: '',
              linkedFileData: undefined,
            },
          ],
          folders: [],
        },
      ],
    }

    const folder = tree.folders[0]
    const changes = collectEntityPathChanges(
      folder,
      'folder',
      'chapters',
      'sections'
    )
    expect(changes).to.deep.equal([
      { oldPath: 'chapters/ch1.tex', newPath: 'sections/ch1.tex' },
      { oldPath: 'chapters/fig.png', newPath: 'sections/fig.png' },
    ])
    expect(Array.from(collectAllProjectPaths(tree)).sort()).to.deep.equal([
      'chapters/ch1.tex',
      'chapters/fig.png',
      'main.tex',
    ])
  })
})
