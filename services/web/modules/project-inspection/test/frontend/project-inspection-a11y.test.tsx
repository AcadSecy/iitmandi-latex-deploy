import fs from 'node:fs'
import path from 'node:path'
import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { fireEvent, render, screen } from '@testing-library/react'
import { ProjectContext } from '@/shared/context/project-context'
import { FileTreeDataContext } from '@/shared/context/file-tree-data-context'
import { FileTreePathContext } from '@/features/file-tree/contexts/file-tree-path'
import { EditorManagerContext } from '@/features/ide-react/context/editor-manager-context'
import { RailProvider } from '@/features/ide-react/context/rail-context'
import ProjectInspectionPanel from '../../frontend/js/components/project-inspection-panel'
import type { ProjectInspectionResult } from '../../frontend/js/types'

const COLORS_SCSS = path.resolve(
  __dirname,
  '../../../../frontend/stylesheets/foundations/colors.scss'
)
const INSPECTION_SCSS = path.resolve(
  __dirname,
  '../../frontend/stylesheets/project-inspection.scss'
)

function loadColorTokens() {
  const scss = fs.readFileSync(COLORS_SCSS, 'utf8')
  const map: Record<string, string> = {}
  for (const match of scss.matchAll(/^\$([a-z0-9-]+):\s*([^;]+);/gm)) {
    map[match[1]] = match[2].trim()
  }
  const resolve = (name: string): string => {
    const val = map[name]
    if (!val) throw new Error(`Unknown color token: ${name}`)
    return val.startsWith('$') ? resolve(val.slice(1)) : val
  }
  return Object.fromEntries(Object.keys(map).map(k => [k, resolve(k)]))
}

function luminance(hex: string) {
  const normalized = hex.replace('#', '')
  const full =
    normalized.length === 3
      ? normalized
          .split('')
          .map(ch => ch + ch)
          .join('')
      : normalized
  const channels = [0, 2, 4].map(i => {
    const c = parseInt(full.slice(i, i + 2), 16) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2]
}

function contrastRatio(fgHex: string, bgHex: string) {
  const l1 = luminance(fgHex)
  const l2 = luminance(bgHex)
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

const SAMPLE_RESULT: ProjectInspectionResult = {
  schemaVersion: 1,
  analysisId: 'analysis-1',
  analyzedAt: '2026-12-25T10:00:00.000Z',
  entryPoints: [{ id: 'doc-main', path: 'main.tex' }],
  overview: {
    fileCount: 2,
    figureCount: 0,
    tableCount: 0,
    citationCount: 0,
    missing: 0,
    unusedUnreferenced: 0,
    duplicate: 0,
    circular: 0,
  },
  graph: {
    roots: ['node-main'],
    nodes: [
      {
        id: 'node-main',
        kind: 'document',
        label: 'main.tex',
        path: 'main.tex',
        status: 'normal',
      },
      {
        id: 'node-chapter',
        kind: 'document',
        label: 'chapter.tex',
        path: 'chapter.tex',
        status: 'normal',
      },
    ],
    edges: [
      {
        id: 'edge-1',
        kind: 'include',
        from: 'node-main',
        to: 'node-chapter',
      },
    ],
    cycles: [],
    truncated: false,
  },
  issues: { byId: {}, truncated: false },
  views: {
    missing: [],
    unused: [],
    duplicate: [],
    circular: [],
    citation: { missing: [], unused: [], duplicate: [] },
  },
  coverage: {
    parsedFiles: 2,
    parseErrors: [],
    dynamicReferences: [],
    ambiguousReferences: [],
    skippedFiles: [],
    suppressedCitationChecks: [],
    truncated: false,
  },
}

describe('<ProjectInspectionPanel /> accessibility', function () {
  let exposedSettings: Record<string, unknown>
  let originalAbortSignalAny: typeof AbortSignal.any

  beforeEach(function () {
    exposedSettings = window.metaAttributesCache.get('ol-ExposedSettings')
    window.metaAttributesCache.set('ol-ExposedSettings', {
      ...exposedSettings,
      validRootDocExtensions: ['tex'],
    })
    // bootstrap.js installs jsdom's AbortController while Node's AbortSignal.any
    // rejects non-native signals.
    originalAbortSignalAny = AbortSignal.any
    AbortSignal.any = (signals: Iterable<AbortSignal>) => [...signals][0]
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    window.metaAttributesCache.set('ol-ExposedSettings', exposedSettings)
    AbortSignal.any = originalAbortSignalAny
  })

  it('does not nest interactive buttons inside summary elements in the dependency tree', async function () {
    fetchMock.post('/project/proj-1/project-inspection/analyze', SAMPLE_RESULT)
    const openDocWithId = sinon.stub().resolves()

    const { container } = render(
      <ProjectContext.Provider
        value={
          {
            projectId: 'proj-1',
            project: { _id: 'proj-1', rootDocId: 'doc-main' },
          } as any
        }
      >
        <RailProvider>
          <FileTreeDataContext.Provider
            value={
              {
                docs: [{ path: 'main.tex', doc: { id: 'doc-main' } }],
              } as any
            }
          >
            <FileTreePathContext.Provider
              value={
                {
                  findEntityByPath: (filePath: string) =>
                    filePath === 'main.tex'
                      ? { type: 'doc', entity: { _id: 'doc-main' } }
                      : null,
                } as any
              }
            >
              <EditorManagerContext.Provider
                value={
                  {
                    openDocs: { awaitBufferedOps: sinon.stub().resolves() },
                    openDocWithId,
                    openFileWithId: sinon.stub(),
                  } as any
                }
              >
                <ProjectInspectionPanel />
              </EditorManagerContext.Provider>
            </FileTreePathContext.Provider>
          </FileTreeDataContext.Provider>
        </RailProvider>
      </ProjectContext.Provider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Analyze Project' }))
    await screen.findByRole('button', { name: 'main.tex' })

    expect(container.querySelectorAll('summary button')).to.have.length(0)

    const mainLink = screen.getByRole('button', { name: 'main.tex' })
    fireEvent.click(mainLink)
    expect(openDocWithId).to.have.been.calledOnceWith('doc-main', undefined)

    const toggle = screen.getByRole('button', {
      name: /Collapse.*main\.tex/i,
    })
    expect(toggle.getAttribute('aria-expanded')).to.equal('true')
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).to.equal('false')
    expect(screen.queryByRole('button', { name: 'chapter.tex' })).to.equal(null)

    fireEvent.click(screen.getByRole('button', { name: /Expand.*main\.tex/i }))
    expect(screen.getByRole('button', { name: 'chapter.tex' })).to.not.equal(
      null
    )
  })

  it('meets WCAG AA 4.5:1 contrast for status tokens on primary and hover backgrounds', function () {
    const tokens = loadColorTokens()
    const scss = fs.readFileSync(INSPECTION_SCSS, 'utf8')

    const readStatusVars = (block: string) => {
      const vars: Record<string, string> = {}
      for (const m of block.matchAll(
        /--project-inspection-status-(missing|unused|duplicate|circular):\s*var\(--([a-z0-9-]+)\)/g
      )) {
        vars[m[1]] = tokens[m[2]]
      }
      return vars
    }

    const lightBlock =
      scss.match(
        /\.project-inspection-panel\s*\{([\s\S]*?)background-color:/
      )?.[1] || ''
    const darkBlock =
      scss.match(
        /\[data-theme='default'\]\s*\.project-inspection-panel\s*\{([\s\S]*?)\}/
      )?.[1] || ''

    const lightVars = readStatusVars(lightBlock)
    const darkVars = readStatusVars(darkBlock)

    expect(Object.keys(lightVars)).to.have.members([
      'missing',
      'unused',
      'duplicate',
      'circular',
    ])
    expect(Object.keys(darkVars)).to.have.members([
      'missing',
      'unused',
      'duplicate',
      'circular',
    ])

    for (const [name, fg] of Object.entries(lightVars)) {
      expect(
        contrastRatio(fg, tokens['bg-light-primary']),
        `light ${name} on primary`
      ).to.be.at.least(4.5)
      expect(
        contrastRatio(fg, tokens['bg-light-secondary']),
        `light ${name} on hover`
      ).to.be.at.least(4.5)
    }
    for (const [name, fg] of Object.entries(darkVars)) {
      expect(
        contrastRatio(fg, tokens['bg-dark-primary']),
        `dark ${name} on primary`
      ).to.be.at.least(4.5)
      expect(
        contrastRatio(fg, tokens['bg-dark-secondary']),
        `dark ${name} on hover`
      ).to.be.at.least(4.5)
    }
    expect(scss).to.match(
      /\.project-inspection-tree-toggle,[\s\S]*?:focus\s*\{/
    )
    const toggleBlock =
      scss.match(/\.project-inspection-tree-toggle\s*\{([\s\S]*?)\}/)?.[1] || ''
    const minWidth = Number(toggleBlock.match(/min-width:\s*(\d+)px/)?.[1])
    const minHeight = Number(toggleBlock.match(/min-height:\s*(\d+)px/)?.[1])
    expect(minWidth).to.be.at.least(24)
    expect(minHeight).to.be.at.least(24)
    expect(scss).to.match(
      /grid-template-columns:\s*minmax\(24px,\s*1\.5rem\)\s+20px\s+minmax\(0,\s*1fr\);/
    )
  })

  it('handles deeply nested, Hindi, long, circular, and empty graphs without nested summary buttons', async function () {
    const longName = `${'a'.repeat(180)}.tex`
    const complexResult: ProjectInspectionResult = {
      ...SAMPLE_RESULT,
      graph: {
        roots: ['node-main'],
        nodes: [
          {
            id: 'node-main',
            kind: 'document',
            label: 'main.tex',
            path: 'main.tex',
            status: 'normal',
          },
          {
            id: 'node-hindi',
            kind: 'document',
            label: 'शोध/अध्याय-१.tex',
            path: 'शोध/अध्याय-१.tex',
            status: 'unused',
          },
          {
            id: 'node-long',
            kind: 'document',
            label: longName,
            path: longName,
            status: 'duplicate',
          },
          {
            id: 'node-cycle',
            kind: 'document',
            label: 'cycle.tex',
            path: 'cycle.tex',
            status: 'circular',
          },
        ],
        edges: [
          { id: 'e1', kind: 'include', from: 'node-main', to: 'node-hindi' },
          { id: 'e2', kind: 'include', from: 'node-hindi', to: 'node-long' },
          { id: 'e3', kind: 'include', from: 'node-long', to: 'node-cycle' },
          { id: 'e4', kind: 'include', from: 'node-cycle', to: 'node-main' },
        ],
        cycles: [['node-main', 'node-hindi', 'node-long', 'node-cycle']],
        truncated: false,
      },
    }
    fetchMock.post('/project/proj-2/project-inspection/analyze', complexResult)

    const { container } = render(
      <ProjectContext.Provider
        value={
          {
            projectId: 'proj-2',
            project: { _id: 'proj-2', rootDocId: 'doc-main' },
          } as any
        }
      >
        <RailProvider>
          <FileTreeDataContext.Provider
            value={
              { docs: [{ path: 'main.tex', doc: { id: 'doc-main' } }] } as any
            }
          >
            <FileTreePathContext.Provider
              value={{ findEntityByPath: () => null } as any}
            >
              <EditorManagerContext.Provider
                value={
                  {
                    openDocs: { awaitBufferedOps: sinon.stub().resolves() },
                    openDocWithId: sinon.stub().resolves(),
                    openFileWithId: sinon.stub(),
                  } as any
                }
              >
                <ProjectInspectionPanel />
              </EditorManagerContext.Provider>
            </FileTreePathContext.Provider>
          </FileTreeDataContext.Provider>
        </RailProvider>
      </ProjectContext.Provider>
    )

    fireEvent.click(screen.getByRole('button', { name: 'Analyze Project' }))
    await screen.findByRole('button', { name: 'शोध/अध्याय-१.tex' })
    expect(container.querySelectorAll('summary button')).to.have.length(0)

    const hindiToggle = screen.getByRole('button', {
      name: 'Expand शोध/अध्याय-१.tex',
    })
    fireEvent.click(hindiToggle)
    const longToggle = await screen.findByRole('button', {
      name: `Expand ${longName}`,
    })
    fireEvent.click(longToggle)
    await screen.findByRole('button', { name: 'cycle.tex' })
    expect(container.querySelectorAll('summary button')).to.have.length(0)
  })
})
