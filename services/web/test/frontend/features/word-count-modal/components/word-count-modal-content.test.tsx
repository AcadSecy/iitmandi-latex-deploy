import { expect } from 'chai'
import sinon from 'sinon'
import fetchMock from 'fetch-mock'
import { screen, waitFor } from '@testing-library/react'
import WordCountModalContent from '@/features/word-count-modal/components/word-count-modal-content'
import { renderWithEditorContext } from '../../../helpers/render-with-context'
import { resetMeta } from '../../../helpers/reset-meta'

const PROJECT_ID = 'project123'
const WORD_COUNT_URL = `express:/project/${PROJECT_ID}/wordcount`
const HISTORY_URL = `express:/project/${PROJECT_ID}/latest/history`

// With the `word-count-client` flag the word count is worked out in the
// browser from the project history, so it works without compiling first.
// Without the flag it asks the server, which counts the last compile's output.
describe('<WordCountModalContent />', function () {
  const mainTex = [
    '\\documentclass{article}',
    '\\begin{document}',
    '\\section{Introduction}',
    'Counting words without compiling the project.',
    '\\end{document}',
  ].join('\n')
  const mainTexHash = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'

  function renderWordCount({ isRestrictedTokenMember = false } = {}) {
    return renderWithEditorContext(
      <WordCountModalContent handleHide={sinon.stub()} />,
      { projectId: PROJECT_ID, isRestrictedTokenMember }
    )
  }

  beforeEach(function () {
    // earlier tests in the same run may replace the meta defaults
    resetMeta()
    localStorage.clear()
    window.metaAttributesCache.set('ol-preventCompileOnLoad', true)
    window.metaAttributesCache.set('ol-splitTestVariants', {})
    fetchMock.removeRoutes().clearHistory()
  })

  afterEach(function () {
    fetchMock.removeRoutes().clearHistory()
    window.metaAttributesCache.delete('ol-splitTestVariants')
  })

  describe('when the word-count-client flag is enabled', function () {
    let anySignal: sinon.SinonStub

    beforeEach(function () {
      // Node's AbortSignal.any() refuses the jsdom signals the test bootstrap
      // provides, so hand back the component's own signal instead.
      anySignal = sinon
        .stub(AbortSignal, 'any')
        .callsFake((signals: AbortSignal[]) => signals[0])
      window.metaAttributesCache.set('ol-splitTestVariants', {
        'word-count-client': 'enabled',
      })
      fetchMock.post(`express:/project/${PROJECT_ID}/flush`, 204)
      fetchMock.get(HISTORY_URL, {
        chunk: {
          history: {
            snapshot: { files: {} },
            changes: [
              {
                operations: [
                  {
                    pathname: 'main.tex',
                    file: { hash: mainTexHash, stringLength: mainTex.length },
                  },
                ],
                timestamp: '2025-01-01T00:00:00.000Z',
              },
            ],
          },
          startVersion: 0,
        },
      })
      fetchMock.get(
        `express:/project/${PROJECT_ID}/blob/${mainTexHash}`,
        mainTex
      )
      fetchMock.get(WORD_COUNT_URL, 500)
    })

    afterEach(function () {
      anySignal.restore()
    })

    it('counts the words in the browser, without the server word count', async function () {
      renderWordCount()

      // the total covers the main text by default: six words, not counting
      // the "Introduction" heading
      await screen.findByText('Total words:')
      const totals = screen.getByText('Total words:').closest('tr')!
      expect(totals.textContent).to.match(/Total words:\s*6(?!\d)/)

      expect(fetchMock.callHistory.called(WORD_COUNT_URL)).to.be.false
      expect(fetchMock.callHistory.called(HISTORY_URL)).to.be.true
    })

    it('asks the server for link sharing viewers, who cannot read the history', async function () {
      fetchMock.removeRoutes()
      fetchMock.post(`express:/project/${PROJECT_ID}/flush`, 403)
      fetchMock.get(HISTORY_URL, 403)
      fetchMock.get(WORD_COUNT_URL, {
        texcount: { textWords: 42, messages: '' },
      })

      renderWordCount({ isRestrictedTokenMember: true })

      await waitFor(
        () => expect(fetchMock.callHistory.called(WORD_COUNT_URL)).to.be.true
      )
      expect(fetchMock.callHistory.called(HISTORY_URL)).to.be.false
      expect(
        fetchMock.callHistory.called(`express:/project/${PROJECT_ID}/flush`)
      ).to.be.false
    })
  })

  describe('when the word-count-client flag is not enabled', function () {
    it('asks the server for the word count of the last compile', async function () {
      fetchMock.get(WORD_COUNT_URL, {
        texcount: { textWords: 42, messages: '' },
      })

      renderWordCount()

      await waitFor(
        () => expect(fetchMock.callHistory.called(WORD_COUNT_URL)).to.be.true
      )
    })
  })
})
