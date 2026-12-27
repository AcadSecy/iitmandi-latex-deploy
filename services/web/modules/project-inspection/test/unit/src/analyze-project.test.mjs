import { describe, expect, it } from 'vitest'
import { analyzeProject } from '../../../app/src/analyzer/analyze-project.mjs'
import { assignContainingEnvironment } from '../../../app/src/analyzer/latex-extractor.mjs'

function document(id, path, content) {
  return { id, path, content, revision: 1 }
}

function snapshot({ documents, files = [], entryPointIds }) {
  return {
    projectId: 'project-id',
    documents,
    files,
    binaryBibliographies: [],
    entryPointIds,
  }
}

function issueTypes(result) {
  return Object.values(result.issues.byId).map(issue => issue.type)
}

describe('project inspection analyzer', function () {
  it('builds the selected dependency scope and reports high-confidence issues', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\input{chapter}
\input{missing}
\begin{figure}
  \includegraphics{figures/used}
\end{figure}
\begin{table}
  \label{tab:not-referenced}
\end{table}
See \ref{fig:missing} and \cite{Used,MissingCitation}.`
          ),
          document(
            'chapter',
            'chapter.tex',
            String.raw`\bibliography{references}`
          ),
          document(
            'bib',
            'references.bib',
            String.raw`@article{Used, title={Used}}
@article{Unused, title={Unused}}
@article{Used, title={Duplicate}}`
          ),
          document('draft', 'draft.tex', 'Draft only.'),
        ],
        files: [
          { id: 'used-image', path: 'figures/used.png' },
          { id: 'old-image', path: 'figures/old.png' },
        ],
      })
    )

    const types = issueTypes(result)
    expect(types).toContain('missing-file')
    expect(types).toContain('missing-reference')
    expect(types).toContain('missing-citation')
    expect(types).toContain('duplicate-bibliography-key')
    expect(types).toContain('unused-bibliography-entry')
    expect(types).toContain('possibly-unused-file')
    expect(types).toContain('unreferenced-figure')
    expect(types).toContain('unreferenced-table')
    expect(types).toContain('unlabeled-figure')
    expect(result.graph.roots).toEqual(['file:main.tex'])
  })

  it('does not treat a standalone includegraphics command as an unlabeled figure', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\includegraphics{figures/logo}`
          ),
        ],
        files: [{ id: 'logo', path: 'figures/logo.png' }],
      })
    )

    expect(issueTypes(result)).not.toContain('unlabeled-figure')
  })

  it('builds semantic figure, table, and reference nodes', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['chapter'],
        documents: [
          document(
            'chapter',
            'sections/example.tex',
            String.raw`\begin{figure}[H]
\centering
\includegraphics[width=\textwidth]{assets/example-diagram.png}
\caption{Example diagram}
\label{fig:example-diagram}
\end{figure}
\begin{table}[H]
\caption{Example data}
\label{tab:example-data}
\end{table}
See \ref{tab:example-data}.`
          ),
        ],
        files: [
          {
            id: 'example-diagram',
            path: 'assets/example-diagram.png',
          },
        ],
      })
    )

    const figure = result.graph.nodes.find(
      node => node.kind === 'figure' && node.label === 'fig:example-diagram'
    )
    const image = result.graph.nodes.find(
      node =>
        node.kind === 'figure-file' &&
        node.label === 'assets/example-diagram.png'
    )
    const table = result.graph.nodes.find(
      node => node.kind === 'table' && node.label === 'tab:example-data'
    )
    const label = result.graph.nodes.find(
      node => node.kind === 'label' && node.label === 'tab:example-data'
    )
    const reference = result.graph.nodes.find(
      node =>
        node.kind === 'reference' && node.label === 'sections/example.tex:11'
    )

    expect(figure).toMatchObject({
      parentId: 'file:sections/example.tex',
      location: { line: 1, column: 0, sourceText: String.raw`\begin{figure}` },
    })
    expect(image).toMatchObject({
      parentId: figure.id,
      path: 'assets/example-diagram.png',
    })
    expect(image.location).toBeUndefined()
    expect(table).toMatchObject({
      parentId: 'file:sections/example.tex',
      location: { line: 7, column: 0, sourceText: String.raw`\begin{table}` },
    })
    expect(label.location).toMatchObject({
      line: 9,
      column: 0,
      sourceText: String.raw`\label{tab:example-data}`,
    })
    expect(reference).toMatchObject({
      location: {
        line: 11,
        column: 4,
        sourceText: String.raw`\ref{tab:example-data}`,
      },
    })
    expect(result.graph.edges).toContainEqual(
      expect.objectContaining({
        kind: 'references',
        from: label.id,
        to: reference.id,
      })
    )
  })

  it('groups repeated citations by source file and keeps exact occurrences', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\input{citations/example}
\bibliography{references}`
          ),
          document(
            'related',
            'citations/example.tex',
            String.raw`First \cite{sample2026reference}.
Second \cite{other, sample2026reference}.
Third \cite{sample2026reference} and \cite{sample2026reference}.`
          ),
          document(
            'bib',
            'references.bib',
            String.raw`@article{sample2026reference, title={Sample Reference}}
@article{other, title={Other}}`
          ),
        ],
      })
    )

    const groups = result.graph.nodes.filter(
      node =>
        node.kind === 'citation' &&
        node.label === 'sample2026reference' &&
        node.parentId === 'file:citations/example.tex'
    )
    expect(groups).toHaveLength(1)
    expect(groups[0].location).toMatchObject({
      path: 'references.bib',
      line: 1,
      sourceText: 'sample2026reference',
    })

    const occurrences = result.graph.nodes
      .filter(
        node =>
          node.kind === 'citation-occurrence' && node.parentId === groups[0].id
      )
      .sort((left, right) => left.location.from - right.location.from)
    expect(occurrences.map(node => node.label)).toEqual([
      'citations/example.tex:1',
      'citations/example.tex:2',
      'citations/example.tex:3',
      'citations/example.tex:3',
    ])
    expect(occurrences.map(node => node.location.sourceText)).toEqual([
      'sample2026reference',
      'sample2026reference',
      'sample2026reference',
      'sample2026reference',
    ])
    expect(new Set(occurrences.map(node => node.location.from)).size).toBe(4)
    expect(result.overview.citationCount).toBe(5)
  })

  it('creates a separate citation group for each source file', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\input{a}
\input{b}
\bibliography{references}`
          ),
          document('a', 'a.tex', String.raw`\cite{shared}`),
          document('b', 'b.tex', String.raw`\cite{shared}`),
          document('bib', 'references.bib', String.raw`@article{shared}`),
        ],
      })
    )

    const groups = result.graph.nodes.filter(
      node => node.kind === 'citation' && node.label === 'shared'
    )
    expect(groups).toHaveLength(2)
    expect(groups.map(node => node.parentId).sort()).toEqual([
      'file:a.tex',
      'file:b.tex',
    ])
    expect(
      groups.map(
        group =>
          result.graph.nodes.filter(node => node.parentId === group.id).length
      )
    ).toEqual([1, 1])
  })

  it('groups missing citation occurrences into one issue', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\cite{missing}
\cite{missing}`
          ),
        ],
      })
    )

    const groups = result.graph.nodes.filter(
      node => node.kind === 'citation' && node.label === 'missing'
    )
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({
      status: 'missing',
      location: {
        path: 'main.tex',
        line: 1,
        sourceText: 'missing',
      },
    })
    const occurrences = result.graph.nodes.filter(
      node => node.parentId === groups[0].id
    )
    expect(occurrences).toHaveLength(2)
    expect(occurrences.every(node => node.status === 'normal')).toBe(true)
    const issues = Object.values(result.issues.byId).filter(
      issue => issue.type === 'missing-citation'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].locations.map(location => location.line)).toEqual([1, 2])
    expect(result.views.missing).toEqual([issues[0].id])
    expect(result.overview.missing).toBe(1)
  })

  it('groups normalized missing targets across source files', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['first', 'second'],
        documents: [
          document(
            'first',
            'sections/first.tex',
            String.raw`\includegraphics{./missing.png}`
          ),
          document(
            'second',
            'chapters/second.tex',
            String.raw`\includegraphics{missing.png}`
          ),
        ],
      })
    )

    const issues = Object.values(result.issues.byId).filter(
      issue => issue.type === 'missing-figure'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].locations.map(location => location.path)).toEqual([
      'chapters/second.tex',
      'sections/first.tex',
    ])
    expect(issues[0].entryPoints.sort()).toEqual(['first', 'second'])
    expect(result.overview.missing).toBe(1)
  })

  it('groups unreferenced definitions by component identity', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\label{orphan}
\label{orphan}`
          ),
        ],
      })
    )

    const issues = Object.values(result.issues.byId).filter(
      issue => issue.type === 'unreferenced-label'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].locations.map(location => location.line)).toEqual([1, 2])
    expect(result.overview.unusedUnreferenced).toBe(1)
  })

  it('groups unused bibliography entries by key', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\bibliography{references}`),
          document(
            'bib',
            'references.bib',
            String.raw`@article{orphan, title={First}}
@article{orphan, title={Second}}`
          ),
        ],
      })
    )

    const issues = Object.values(result.issues.byId).filter(
      issue => issue.type === 'unused-bibliography-entry'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].locations.map(location => location.line)).toEqual([1, 2])
    expect(result.overview.unusedUnreferenced).toBe(1)
  })

  it('groups duplicate components found through multiple entry points', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['first', 'second'],
        documents: [
          document(
            'first',
            'first.tex',
            String.raw`\label{shared}
\label{shared}`
          ),
          document(
            'second',
            'second.tex',
            String.raw`\label{shared}
\label{shared}`
          ),
        ],
      })
    )

    const issues = Object.values(result.issues.byId).filter(
      issue => issue.type === 'duplicate-label'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].locations).toHaveLength(4)
    expect(issues[0].entryPoints.sort()).toEqual(['first', 'second'])
    expect(result.overview.duplicate).toBe(1)
  })

  it('navigates a duplicate citation key to its first bibliography entry', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\cite{shared}
\bibliography{references}`
          ),
          document(
            'bib',
            'references.bib',
            String.raw`@article{shared, title={First}}
@article{shared, title={Second}}`
          ),
        ],
      })
    )

    const group = result.graph.nodes.find(
      node => node.kind === 'citation' && node.label === 'shared'
    )
    expect(group.location).toMatchObject({
      path: 'references.bib',
      line: 1,
      sourceText: 'shared',
    })
    expect(issueTypes(result)).toContain('duplicate-bibliography-key')
  })

  it('uses path and line fallbacks for unlabeled environments', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\begin{figure}
content
\end{figure}
\begin{table}
content
\end{table}`
          ),
        ],
      })
    )

    expect(result.graph.nodes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'figure',
          label: 'Figure main.tex:1',
        }),
        expect.objectContaining({
          kind: 'table',
          label: 'Table main.tex:4',
        }),
      ])
    )
  })

  it.each(['figure', 'figure*', 'table', 'table*', 'longtable'])(
    'warns when the %s environment has no label',
    environment => {
      const result = analyzeProject(
        snapshot({
          entryPointIds: ['main'],
          documents: [
            document(
              'main',
              'main.tex',
              `\\begin{${environment}}\ncontent\n\\end{${environment}}`
            ),
          ],
        })
      )

      expect(issueTypes(result)).toContain(
        environment.startsWith('figure')
          ? 'unlabeled-figure'
          : 'unlabeled-table'
      )
    }
  )

  it('calculates duplicate labels independently for each selected root', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['first', 'second'],
        documents: [
          document('first', 'first.tex', String.raw`\label{shared:name}`),
          document('second', 'second.tex', String.raw`\label{shared:name}`),
        ],
      })
    )

    expect(issueTypes(result)).not.toContain('duplicate-label')
  })

  it('includes a project-local document class and its internal input', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\documentclass[review]{projectreport}`
          ),
          document('class', 'projectreport.cls', String.raw`\input{settings}`),
          document('settings', 'settings.def', 'settings'),
        ],
      })
    )

    const classCommand = result.graph.nodes.find(
      node => node.kind === 'include' && node.label === 'projectreport'
    )
    const settingsCommand = result.graph.nodes.find(
      node => node.kind === 'include' && node.label === 'settings'
    )

    expect(classCommand).toMatchObject({
      parentId: 'file:main.tex',
      location: {
        path: 'main.tex',
        line: 1,
        sourceText: 'projectreport',
      },
    })
    expect(result.graph.edges).toContainEqual(
      expect.objectContaining({
        kind: 'include',
        from: classCommand.id,
        to: 'file:projectreport.cls',
      })
    )
    expect(settingsCommand).toMatchObject({
      parentId: 'file:projectreport.cls',
    })
    expect(result.graph.edges).toContainEqual(
      expect.objectContaining({
        kind: 'include',
        from: settingsCommand.id,
        to: 'file:settings.def',
      })
    )
    expect(result.overview.fileCount).toBe(3)
    expect(issueTypes(result)).not.toContain('possibly-unused-file')
  })

  it('keeps the existing tex priority for extensionless input', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\input{shared}`),
          document('tex', 'shared.tex', 'tex file'),
          document('def', 'shared.def', 'def file'),
        ],
      })
    )

    const input = result.graph.nodes.find(
      node => node.kind === 'include' && node.label === 'shared'
    )
    expect(result.graph.edges).toContainEqual(
      expect.objectContaining({
        kind: 'include',
        from: input.id,
        to: 'file:shared.tex',
      })
    )
    expect(result.overview.fileCount).toBe(2)
  })

  it('ignores document classes that are not stored in the project', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\documentclass{article}`),
        ],
      })
    )

    expect(
      result.graph.nodes.some(
        node => node.kind === 'include' && node.label === 'article'
      )
    ).toBe(false)
    expect(issueTypes(result)).not.toContain('missing-file')
  })

  it('follows project-local LoadClass dependencies from class files', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\documentclass{custom}`),
          document(
            'custom',
            'custom.cls',
            String.raw`\LoadClassWithOptions{base}`
          ),
          document('base', 'base.cls', 'base class'),
        ],
      })
    )

    const loadClass = result.graph.nodes.find(
      node => node.kind === 'include' && node.label === 'base'
    )
    expect(loadClass).toMatchObject({ parentId: 'file:custom.cls' })
    expect(result.graph.edges).toContainEqual(
      expect.objectContaining({
        kind: 'include',
        from: loadClass.id,
        to: 'file:base.cls',
      })
    )
    expect(result.overview.fileCount).toBe(3)
  })

  it('does not create dependencies for package-loading commands', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\usepackage{local}\RequirePackage{required}`
          ),
          document('local', 'local.sty', 'local package'),
          document('required', 'required.sty', 'required package'),
        ],
      })
    )

    expect(
      result.graph.nodes.some(
        node =>
          node.kind === 'include' && ['local', 'required'].includes(node.label)
      )
    ).toBe(false)
    expect(result.overview.fileCount).toBe(1)
  })

  it('reports an include cycle without recursing indefinitely', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\input{chapter}`),
          document('chapter', 'chapter.tex', String.raw`\input{main}`),
        ],
      })
    )

    expect(result.overview.circular).toBe(1)
    const issue = Object.values(result.issues.byId).find(
      item => item.type === 'circular-dependency'
    )
    expect(issue.status).toBe('circular')
    expect(issue.cycleEdges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          from: 'main.tex',
          to: 'chapter.tex',
          location: expect.objectContaining({
            path: 'main.tex',
            line: 1,
            column: 7,
            sourceText: 'chapter',
          }),
        }),
        expect.objectContaining({
          from: 'chapter.tex',
          to: 'main.tex',
          location: expect.objectContaining({
            path: 'chapter.tex',
            line: 1,
            column: 7,
            sourceText: 'main',
          }),
        }),
      ])
    )
    expect(issue.title).toBe('inspection_issue_circular_dependency')
    expect(issue.target).toContain(' ↔ ')
  })

  it('reports each edge in a multi-file include cycle', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['a'],
        documents: [
          document('a', 'a.tex', String.raw`\input{b}`),
          document('b', 'b.tex', String.raw`\input{c}`),
          document('c', 'c.tex', String.raw`\input{a}`),
        ],
      })
    )

    const issue = Object.values(result.issues.byId).find(
      item => item.type === 'circular-dependency'
    )
    expect(issue.cycleEdges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: 'a.tex', to: 'b.tex' }),
        expect.objectContaining({ from: 'b.tex', to: 'c.tex' }),
        expect.objectContaining({ from: 'c.tex', to: 'a.tex' }),
      ])
    )
  })

  it('groups the same cycle found through multiple entry points', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['a', 'b'],
        documents: [
          document('a', 'a.tex', String.raw`\input{b}`),
          document('b', 'b.tex', String.raw`\input{a}`),
        ],
      })
    )

    const issues = Object.values(result.issues.byId).filter(
      issue => issue.type === 'circular-dependency'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].entryPoints.sort()).toEqual(['a', 'b'])
    expect(issues[0].cycleEdges).toHaveLength(2)
    expect(result.views.circular).toEqual([issues[0].id])
    expect(result.overview.circular).toBe(1)
  })

  it('reports the include location for a self-cycle', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [document('main', 'main.tex', String.raw`\input{main}`)],
      })
    )

    const issue = Object.values(result.issues.byId).find(
      item => item.type === 'circular-dependency'
    )
    expect(issue.cycleEdges).toEqual([
      {
        from: 'main.tex',
        to: 'main.tex',
        location: expect.objectContaining({
          path: 'main.tex',
          line: 1,
          column: 7,
          sourceText: 'main',
        }),
      },
    ])
  })

  it('reports equivalent figure captions as one duplicate issue', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\begin{figure}
\caption[First]{Shared {Figure}~Caption}
\label{fig:first}
\end{figure}
\begin{figure}
\caption{ shared figure   caption }
\label{fig:second}
\end{figure}`
          ),
        ],
      })
    )

    const issues = Object.values(result.issues.byId).filter(
      issue => issue.type === 'duplicate-figure-caption'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0]).toMatchObject({
      title: 'inspection_issue_duplicate_figure_caption',
      target: 'Shared {Figure}~Caption',
      category: 'figure',
      status: 'duplicate',
    })
    expect(issues[0].locations).toEqual([
      expect.objectContaining({
        path: 'main.tex',
        line: 2,
        sourceText: String.raw`\caption[First]{Shared {Figure}~Caption}`,
      }),
      expect.objectContaining({
        path: 'main.tex',
        line: 6,
        sourceText: String.raw`\caption{ shared figure caption }`,
      }),
    ])
    expect(issues[0].nodeIds).toHaveLength(2)
    expect(result.views.duplicate).toContain(issues[0].id)
    expect(result.overview.duplicate).toBe(1)
    expect(
      result.graph.nodes.filter(
        node => node.kind === 'figure' && node.status === 'duplicate'
      )
    ).toHaveLength(2)
  })

  it('reports duplicate table captions separately from figure captions', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\begin{table}
\caption{Shared caption}
\label{tab:first}
\end{table}
\begin{table*}
\caption{SHARED CAPTION}
\label{tab:second}
\end{table*}
\begin{figure}
\caption{Shared caption}
\label{fig:only}
\end{figure}`
          ),
        ],
      })
    )

    const duplicateIssues = result.views.duplicate.map(
      id => result.issues.byId[id]
    )
    expect(duplicateIssues).toEqual([
      expect.objectContaining({
        type: 'duplicate-table-caption',
        title: 'inspection_issue_duplicate_table_caption',
        target: 'Shared caption',
      }),
    ])
    expect(
      result.graph.nodes.filter(
        node => node.kind === 'table' && node.status === 'duplicate'
      )
    ).toHaveLength(2)
    expect(
      result.graph.nodes.find(node => node.kind === 'figure')?.status
    ).not.toBe('duplicate')
  })

  it('ignores captions outside supported environments and selected scopes', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\caption{Repeated caption}
\begin{figure}
\caption{Repeated caption}
\label{fig:main}
\end{figure}`
          ),
          document(
            'outside',
            'outside.tex',
            String.raw`\begin{figure}
\caption{Repeated caption}
\label{fig:outside}
\end{figure}`
          ),
        ],
      })
    )

    expect(issueTypes(result)).not.toContain('duplicate-figure-caption')
    expect(issueTypes(result)).not.toContain('duplicate-table-caption')
  })

  it('reports bibliography entries with equivalent normalized titles', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\bibliography{references}`),
          document(
            'bib',
            'references.bib',
            String.raw`@article{First, title={A {Sample}~Document}}
@book{Second, TITLE=" a sample" # " document "}`
          ),
        ],
      })
    )

    const issues = Object.values(result.issues.byId).filter(
      item => item.type === 'duplicate-bibliography-title'
    )
    expect(issues).toHaveLength(1)
    expect(issues[0].title).toBe(
      'inspection_issue_duplicate_bibliography_title'
    )
    expect(issues[0].target).toBe('A Sample Document')
    expect(issues[0].locations).toEqual([
      expect.objectContaining({
        path: 'references.bib',
        line: 1,
        sourceText: 'title={A {Sample}~Document}',
      }),
      expect.objectContaining({
        path: 'references.bib',
        line: 2,
        sourceText: 'TITLE=" a sample" # " document "',
      }),
    ])
    expect(result.views.duplicate).toContain(issues[0].id)
  })

  it('does not report the same entries twice when key and title both match', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\bibliography{references}`),
          document(
            'bib',
            'references.bib',
            String.raw`@article{Same, title={Same title}}
@book{Same, title={Same title}}`
          ),
        ],
      })
    )

    const duplicateTypes = result.views.duplicate.map(
      id => result.issues.byId[id].type
    )
    expect(duplicateTypes).toEqual(['duplicate-bibliography-key'])
  })

  it('skips dynamic titles and bibliography files outside the selected scope', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\bibliography{references}`),
          document(
            'bib',
            'references.bib',
            String.raw`@article{First, title=sharedTitle}
@book{Second, title=sharedTitle}
@misc{NoTitle}`
          ),
          document(
            'unused-bib',
            'unused.bib',
            String.raw`@article{OutsideA, title={Outside}}
@book{OutsideB, title={Outside}}`
          ),
        ],
      })
    )

    expect(issueTypes(result)).not.toContain('duplicate-bibliography-title')
  })

  it('applies graphicspath across included files without leaking between roots', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main', 'other'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\graphicspath{{images/}}
\input{chapters/ch1}`
          ),
          document(
            'ch1',
            'chapters/ch1.tex',
            String.raw`\begin{figure}
\includegraphics{plot}
\label{fig:plot}
\end{figure}
\ref{fig:plot}`
          ),
          document('other', 'other.tex', String.raw`\includegraphics{plot}`),
        ],
        files: [{ id: 'plot', path: 'images/plot.png' }],
      })
    )

    const missingFigures = Object.values(result.issues.byId).filter(
      issue => issue.type === 'missing-figure'
    )
    expect(missingFigures).toHaveLength(1)
    expect(missingFigures[0].locations.map(item => item.path)).toEqual([
      'other.tex',
    ])
    expect(missingFigures[0].entryPoints).toEqual(['other'])
    expect(issueTypes(result)).not.toContain('unreferenced-figure')
    expect(
      result.graph.nodes.find(node => node.id.startsWith('figure-file:ch1:'))
    ).toMatchObject({ path: 'images/plot.png', entityId: 'plot' })
  })

  it('ignores commands inside verbatim*, fancyvrb, and filecontents environments', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\begin{filecontents*}{sample.tex}
\input{nope} \ref{nope} \cite{nope} \includegraphics{nope.png}
\end{filecontents*}
\begin{verbatim*}
\input{vs1} \label{vs1} \ref{vs2} \cite{vs3} \includegraphics{vs4.png}
\end{verbatim*}
\begin{Verbatim*}
\label{fvs1} \ref{fvs2} \cite{fvs3}
\end{Verbatim*}
\begin{BVerbatim}
\label{bv1} \ref{bv2} \cite{bv3}
\end{BVerbatim}
\ref{sec:real-missing}`
          ),
        ],
      })
    )

    expect(
      Object.values(result.issues.byId).map(issue => [issue.type, issue.target])
    ).toEqual([['missing-reference', 'sec:real-missing']])
  })

  it('does not emit static issues from macro or environment definitions', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\newcommand{\myfig}{\begin{figure}\caption{Cap}\label{fig:tmpl}\end{figure}}
\newcommand{\myref}{\ref{sec:fake}}
\def\otherfig{\includegraphics{fake.png}}
\newenvironment{myenv}{\begin{figure}}{\label{fig:env}\end{figure}}
\newcommand{\plainmacro}{Hello world}
\section{Real}\label{sec:real}
\ref{sec:real}`
          ),
        ],
      })
    )

    expect(Object.values(result.issues.byId)).toEqual([])
    expect(result.coverage.dynamicReferences.map(item => item.kind)).toEqual(
      expect.arrayContaining(['label', 'reference', 'includegraphics'])
    )
  })

  it('strips inline comments from command arguments and bare inputs', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\input ch1% comment
\input{sec% comment
ond}
\section{S}\label{sec:s% comment
}
\begin{figure}
\includegraphics{img% comment
.png}
\caption{Cap 1% note 1
}
\label{fig:one}
\end{figure}
\begin{figure}
\caption{Cap 1% note 2
}
\label{fig:two}
\end{figure}
See \ref{sec:s% comment
}, \ref{fig:one}, \ref{fig:two}, \cite[see k1]{k1,% comment
k2}.
\bibliography{refs% comment
}`
          ),
          document('c1', 'ch1.tex', 'One'),
          document('c2', 'second.tex', 'Two'),
          document(
            'bib',
            'refs.bib',
            String.raw`@article{k1, title={One}}
@article{k2, title={Two}}`
          ),
        ],
        files: [{ id: 'img', path: 'img.png' }],
      })
    )

    expect(
      Object.values(result.issues.byId).map(issue => [issue.type, issue.target])
    ).toEqual([['duplicate-figure-caption', 'Cap 1']])
    const k1Citation = result.graph.nodes.find(
      node =>
        node.kind === 'citation-occurrence' && node.parentId.endsWith(':k1')
    )
    expect(k1Citation.location.column).toBe(47)
  })

  it('tracks range refs, biblatex multicites, and hyperref labels', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\section{Intro \crefrange{eq:start}{eq:end}}\label{sec:intro}
\begin{equation}a\label{eq:start}\end{equation}
\begin{equation}b\label{eq:end}\end{equation}
\begin{figure}\caption{\Crefrange{fig:a}{fig:b}}\label{fig:a}\end{figure}
\begin{figure}\caption{B}\label{fig:b}\end{figure}
\footnote{\cpagerefrange{sec:intro}{sec:end}}
\section{End}\label{sec:end}
See \hyperref[sec:intro]{intro}, \vrefrange{fig:a}{fig:b}.
See \textbf{\cites{a}{b}}, \parencites[p.~1]{a}[p.~2]{c} and trailing {notakey}.
\footcites{d}{e}
\defcitealias{a}{Alias Name}
\addbibresource{refs.bib}`
          ),
          document(
            'bib',
            'refs.bib',
            String.raw`@article{a, title={Alpha}}
@article{b, title={Beta}}
@article{c, title={Gamma}}
@article{d, title={Delta}}
@article{e, title={Epsilon}}`
          ),
        ],
      })
    )

    expect(Object.values(result.issues.byId)).toEqual([])
  })

  it('does not drop citations in long multicite lists', function () {
    const keys = Array.from({ length: 60 }, (_, index) => `k${index}`)
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            `\\cites${keys.map(key => `{${key}}`).join('')}\n\\bibliography{refs}`
          ),
          document(
            'bib',
            'refs.bib',
            keys.map(key => `@article{${key}, title={T${key}}}`).join('\n')
          ),
        ],
      })
    )

    expect(Object.values(result.issues.byId)).toEqual([])
  })

  it('suppresses possibly-unused-file when matching dynamic include or bibliography exists', function () {
    const withDynamicInput = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\input{\chap}`),
          document('c1', 'ch1.tex', 'Chapter 1'),
          document('bib', 'refs.bib', '@article{a, title={A}}'),
        ],
      })
    )
    expect(issueTypes(withDynamicInput)).not.toContain('possibly-unused-file')

    const withDynamicBib = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\bibliography{\mybib}`),
          document('c1', 'ch1.tex', 'Chapter 1'),
          document('bib', 'refs.bib', '@article{a, title={A}}'),
        ],
      })
    )
    expect(
      Object.values(withDynamicBib.issues.byId)
        .filter(issue => issue.type === 'possibly-unused-file')
        .map(issue => issue.target)
    ).toEqual(['ch1.tex'])
  })

  it('does not flag local style files loaded by usepackage or RequirePackage as unused', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\usepackage{amsmath, local}
\RequirePackage{required}`
          ),
          document('local', 'local.sty', String.raw`\RequirePackage{nested}`),
          document('nested', 'nested.sty', 'nested package'),
          document('required', 'required.sty', 'required package'),
          document('unused', 'unused.sty', 'unused package'),
        ],
      })
    )

    expect(
      Object.values(result.issues.byId)
        .filter(issue => issue.type === 'possibly-unused-file')
        .map(issue => issue.target)
    ).toEqual(['unused.sty'])
    expect(result.overview.fileCount).toBe(1)
  })

  it('resolves dotted basenames without known extensions', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\input{sec_01-intro.v2}
\includegraphics{results.v2}
\includegraphics{figure.png}
\bibliography{refs.2024}`
          ),
          document('sec', 'sec_01-intro.v2.tex', 'Intro'),
          document('bib', 'refs.2024.bib', '@article{a, title={A}}'),
        ],
        files: [
          { id: 'res', path: 'results.v2.pdf' },
          { id: 'fig', path: 'figure.png.pdf' },
        ],
      })
    )

    expect(
      Object.values(result.issues.byId).map(issue => [issue.type, issue.target])
    ).toEqual([
      ['missing-figure', 'figure.png'],
      ['unreferenced-figure', 'figure.png.pdf'],
      ['unused-bibliography-entry', 'a'],
    ])
  })

  it('guards macro-wrapped unknown commands parsed as DefinitionFragmentUnknownCommand', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\newcommand{\wrapPkg}{\RequirePackage{local}}
\newcommand{\wrapCls}{\LoadClass{localcls}}
\newcommand{\wrapBib}{\addbibresource{refs.bib}}
\newcommand{\wrapPath}{\graphicspath{{figs/}}}
\newcommand{\wrapHref}{\hyperref[sec:missing]{go}}
\newcommand{\wrapItem}{\bibitem{ghost} Ghost}
\def\defPkg{\RequirePackage{other}}
\newenvironment{wrapEnv}{\graphicspath{{more/}}}{\bibitem{envghost}}`
          ),
          document('local', 'local.sty', 'local'),
          document('other', 'other.sty', 'other'),
          document('cls', 'localcls.cls', 'class'),
          document('bib', 'refs.bib', '@article{a, title={A}}'),
        ],
        files: [{ id: 'fig', path: 'figs/plot.png' }],
      })
    )

    expect(
      result.graph.nodes.some(
        node => node.kind === 'include' && node.label === 'localcls'
      )
    ).toBe(false)
    expect(
      result.graph.nodes.some(
        node => node.kind === 'bibliography' && node.label === 'refs.bib'
      )
    ).toBe(false)
    expect(
      result.graph.nodes.some(
        node => node.kind === 'reference' && node.label === 'sec:missing'
      )
    ).toBe(false)
    expect(
      result.graph.nodes.some(
        node => node.kind === 'bibliography-entry' && node.label === 'ghost'
      )
    ).toBe(false)
    expect(issueTypes(result)).not.toContain('missing-reference')
    expect(issueTypes(result)).not.toContain('unused-bibliography-entry')
    expect(result.coverage.dynamicReferences.map(item => item.kind)).toEqual(
      expect.arrayContaining([
        'package',
        'addbibresource',
        'graphicspath',
        'reference',
        'bibliography-entry',
      ])
    )
  })

  it('resolves child graphicspath relative to the root document directory', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\input{chapters/ch1}`),
          document(
            'ch1',
            'chapters/ch1.tex',
            String.raw`\graphicspath{{figs/}}
\includegraphics{plot}`
          ),
        ],
        files: [{ id: 'plot', path: 'chapters/figs/plot.png' }],
      })
    )

    expect(
      Object.values(result.issues.byId).map(issue => [issue.type, issue.target])
    ).toEqual([
      ['missing-figure', 'plot'],
      ['unreferenced-figure', 'chapters/figs/plot.png'],
    ])
  })

  it('does not flag helper files included by a local style file as unused', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document('main', 'main.tex', String.raw`\usepackage{local}`),
          document('local', 'local.sty', String.raw`\input{helper}`),
          document(
            'helper',
            'helper.tex',
            String.raw`\input{subhelper}
\RequirePackage{subpkg}`
          ),
          document('subhelper', 'subhelper.def', 'helper def'),
          document('subpkg', 'subpkg.sty', 'sub package'),
          document('unused', 'unused.tex', 'unused'),
        ],
      })
    )

    expect(
      Object.values(result.issues.byId)
        .filter(issue => issue.type === 'possibly-unused-file')
        .map(issue => issue.target)
    ).toEqual(['unused.tex'])
    expect(result.overview.fileCount).toBe(1)
  })

  it('handles nested macros, Hindi graphicspath roots, and cyclic style helpers', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'शोध/main.tex',
            String.raw`\usepackage{शैली}
\input{अध्याय/one}
\newcommand{\outer}{\newcommand{\inner}{\RequirePackage{ghost}}}
\renewcommand{\wrap}[1]{\addbibresource{#1}}
\renewenvironment{env}{\LoadClass{ghostcls}}{\hyperref[sec:ghost]{x}}`
          ),
          document(
            'ch1',
            'शोध/अध्याय/one.tex',
            String.raw`\graphicspath{{चित्र/}}
\includegraphics{plot}`
          ),
          document('sty', 'शोध/शैली.sty', String.raw`\input{सहायक}`),
          document('helper', 'शोध/सहायक.tex', String.raw`\input{शैली}`),
          document('cls', 'ghostcls.cls', 'class'),
        ],
        files: [{ id: 'child-plot', path: 'शोध/अध्याय/चित्र/plot.png' }],
      })
    )

    expect(
      Object.values(result.issues.byId).map(issue => [issue.type, issue.target])
    ).toEqual([
      ['missing-figure', 'plot'],
      ['possibly-unused-file', 'ghostcls.cls'],
      ['unreferenced-figure', 'शोध/अध्याय/चित्र/plot.png'],
    ])
  })

  it('assigns labels, captions, and figures to the innermost containing environment', function () {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main'],
        documents: [
          document(
            'main',
            'main.tex',
            String.raw`\begin{figure}
\begin{figure}
\includegraphics{inner.png}
\caption{Inner caption}
\label{fig:inner}
\end{figure}
\caption{Outer caption}
\label{fig:outer}
\end{figure}
See \ref{fig:inner}.`
          ),
        ],
        files: [{ id: 'inner-img', path: 'inner.png' }],
      })
    )

    const outer = result.graph.nodes.find(
      node => node.kind === 'figure' && node.label === 'fig:outer'
    )
    const inner = result.graph.nodes.find(
      node => node.kind === 'figure' && node.label === 'fig:inner'
    )
    const innerImg = result.graph.nodes.find(
      node => node.kind === 'figure-file' && node.label === 'inner.png'
    )
    expect(outer).toBeDefined()
    expect(inner).toBeDefined()
    expect(innerImg.parentId).toBe(inner.id)
    expect(
      Object.values(result.issues.byId)
        .filter(issue => issue.type === 'unreferenced-figure')
        .map(issue => issue.target)
    ).toEqual(['fig:outer'])
  })

  it('handles 3-deep nested environments, empty files, Hindi names, and a 550-file include chain', function () {
    const docs = [
      document(
        'root',
        'main.tex',
        String.raw`\documentclass{article}
\begin{document}
\begin{figure}
\begin{table}
\begin{figure}
\includegraphics{शोध/अंदर.png}
\caption{भीतरी चित्र}
\label{fig:deep}
\end{figure}
\caption{तालिका}
\label{tab:mid}
\end{table}
\caption{बाहरी चित्र}
\label{fig:top}
\end{figure}
\input{empty}
\input{chain0}
See \ref{fig:deep} and \ref{tab:mid}.
\end{document}`
      ),
      document('empty', 'empty.tex', ''),
    ]
    for (let i = 0; i < 550; i++) {
      docs.push(
        document(
          `c${i}`,
          `chain${i}.tex`,
          i < 549 ? `\\input{chain${i + 1}}\nText ${i}.\n` : 'End.\n'
        )
      )
    }
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['root'],
        documents: docs,
        files: [{ id: 'img', path: 'शोध/अंदर.png' }],
      })
    )
    const deep = result.graph.nodes.find(
      node => node.kind === 'figure' && node.label === 'fig:deep'
    )
    const img = result.graph.nodes.find(
      node => node.kind === 'figure-file' && node.label === 'शोध/अंदर.png'
    )
    expect(deep).toBeDefined()
    expect(img?.parentId).toBe(deep.id)
    expect(
      Object.values(result.issues.byId)
        .filter(issue => issue.type === 'unreferenced-figure')
        .map(issue => issue.target)
    ).toEqual(['fig:top'])
  })

  it('picks the earlier environment when two containing environments share the same span', function () {
    const first = { name: 'first', kind: 'figure', from: 0, to: 100 }
    const second = { name: 'second', kind: 'figure', from: 0, to: 100 }
    const matches = []
    assignContainingEnvironment(
      [{ location: { from: 10, to: 20 } }],
      [first, second],
      null,
      containing => matches.push(containing.name)
    )
    expect(matches).toEqual(['first'])
  })

  function missing(files, uploads = []) {
    const result = analyzeProject(
      snapshot({
        entryPointIds: ['main.tex'],
        documents: Object.entries(files).map(([path, content]) =>
          document(path, path, content)
        ),
        files: uploads.map(path => ({ id: path, path })),
      })
    )
    return Object.values(result.issues.byId)
      .filter(issue =>
        /^missing|^unreferenced-label|^possibly-unused/.test(issue.type)
      )
      .map(issue => `${issue.type}: ${issue.target}`)
  }

  it('knows the labels that listings, slides and boxes take as an option', function () {
    expect(
      missing({
        'main.tex': String.raw`\ref{lst:a} \ref{lst:b} \ref{lst:c} \ref{fr} \ref{box}
\begin{lstlisting}[language=C, caption={One, two}, label={lst:a}]
x[label=no]
\end{lstlisting}
\begin{lstlisting}[label=lst:b,
  caption=B]
\end{lstlisting}
\lstinputlisting[caption=C, label=lst:c]{c.c}
\begin{frame}[label=fr, fragile]{Title}\end{frame}
\begin{tcolorbox}[title=T, label=box]\end{tcolorbox}`,
      })
    ).toEqual([])
  })

  it('still reports a reference that no listing defines, and does not take the label of a list for one', function () {
    expect(
      missing({
        'main.tex': String.raw`\ref{lst:b} \ref{a}
\begin{lstlisting}[label=lst:a]
\end{lstlisting}
\begin{enumerate}[label=a]\item x\end{enumerate}`,
      })
    ).toEqual(['missing-reference: a', 'missing-reference: lst:b'])
  })

  it('reports no missing reference when labels come from another document or from a theorem box', function () {
    expect(
      missing({ 'main.tex': String.raw`\externaldocument{other}\ref{o}` })
    ).toEqual([])
    expect(
      missing({
        'main.tex': String.raw`\newtcbtheorem{theo}{Theorem}{}{th}
\begin{theo}{Name}{one}x\end{theo}\ref{th:one}`,
      })
    ).toEqual([])
    expect(
      missing({ 'main.tex': String.raw`Page \thepage\ of \pageref{LastPage}` })
    ).toEqual([])
  })

  it('finds pictures whose file name ends in capital letters', function () {
    expect(
      missing(
        {
          'main.tex': String.raw`\graphicspath{{images/}}
\includegraphics{photo}\includegraphics{scan}\includegraphics{none}`,
        },
        ['photo.JPG', 'images/scan.PNG']
      )
    ).toEqual(['missing-figure: none'])
  })

  it('does not report files that LaTeX brings along', function () {
    expect(
      missing({
        'main.tex': String.raw`\input{glyphtounicode}
\includegraphics{example-image}\includegraphics{example-image-a.pdf}
\bibliography{IEEEabrv,refs}`,
        'refs.bib': '',
      })
    ).toEqual([])
  })

  it('follows import and subimport into their folder', function () {
    expect(
      missing(
        {
          'main.tex': String.raw`\import{chapters/}{one}\subimport{chapters}{two.tex}
\import{chapters/}{three}\ref{sec:one}`,
          'chapters/one.tex': String.raw`\section{One}\label{sec:one}\includegraphics{plot}`,
          'chapters/two.tex': 'Two',
        },
        ['chapters/plot.png']
      )
    ).toEqual(['missing-file: chapters/three'])
  })
})
