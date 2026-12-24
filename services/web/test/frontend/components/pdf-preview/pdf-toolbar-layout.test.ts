import { expect } from 'chai'
import {
  getPdfToolbarMode,
  PDF_TOOLBAR_COMPACT_MIN_WIDTH,
  PDF_TOOLBAR_DETACHED_SYNCTEX_WIDTH,
  PDF_TOOLBAR_FULL_MIN_WIDTH,
  PDF_TOOLBAR_FULL_WIDE_MIN_WIDTH,
  PDF_TOOLBAR_MODE_HYSTERESIS,
  resolvePdfToolbarLayoutStep,
  stepDownPdfToolbarLayout,
} from '../../../../frontend/js/features/pdf-preview/util/pdf-toolbar-layout'

describe('getPdfToolbarMode', function () {
  it('returns narrow for the 768 px tablet PDF pane (~276 px)', function () {
    expect(getPdfToolbarMode(276)).to.equal('narrow')
    expect(getPdfToolbarMode(PDF_TOOLBAR_COMPACT_MIN_WIDTH - 1)).to.equal(
      'narrow'
    )
  })

  it('returns narrow for empty or invalid widths', function () {
    expect(getPdfToolbarMode(0)).to.equal('narrow')
    expect(getPdfToolbarMode(-10)).to.equal('narrow')
    expect(getPdfToolbarMode(Number.NaN)).to.equal('narrow')
  })

  it('returns compact for phone PDF widths and narrow tablet panes', function () {
    expect(getPdfToolbarMode(PDF_TOOLBAR_COMPACT_MIN_WIDTH)).to.equal('compact')
    expect(getPdfToolbarMode(360)).to.equal('compact')
    expect(getPdfToolbarMode(390)).to.equal('compact')
    expect(getPdfToolbarMode(PDF_TOOLBAR_FULL_MIN_WIDTH - 1)).to.equal(
      'compact'
    )
  })

  it('returns full when there is room for all controls and a Draft mark', function () {
    expect(getPdfToolbarMode(PDF_TOOLBAR_FULL_MIN_WIDTH)).to.equal('full')
    expect(getPdfToolbarMode(600)).to.equal('full')
  })

  it('reserves width for the compile timer, Switch to editor and detached Show in code', function () {
    expect(
      getPdfToolbarMode(PDF_TOOLBAR_FULL_MIN_WIDTH + 40, {
        showCompileTimer: true,
      })
    ).to.equal('compact')
    expect(
      getPdfToolbarMode(PDF_TOOLBAR_FULL_MIN_WIDTH + 80, {
        showCompileTimer: true,
      })
    ).to.equal('full')
    expect(
      getPdfToolbarMode(PDF_TOOLBAR_FULL_MIN_WIDTH + 100, {
        showSwitchToEditor: true,
      })
    ).to.equal('compact')
    expect(
      getPdfToolbarMode(PDF_TOOLBAR_FULL_MIN_WIDTH + 150, {
        showSwitchToEditor: true,
      })
    ).to.equal('full')
    expect(
      getPdfToolbarMode(
        PDF_TOOLBAR_FULL_MIN_WIDTH + PDF_TOOLBAR_DETACHED_SYNCTEX_WIDTH - 20,
        {
          showDetachedSynctex: true,
        }
      )
    ).to.equal('compact')
    expect(
      getPdfToolbarMode(
        PDF_TOOLBAR_FULL_MIN_WIDTH + PDF_TOOLBAR_DETACHED_SYNCTEX_WIDTH,
        {
          showDetachedSynctex: true,
        }
      )
    ).to.equal('full')
  })
})

describe('resolvePdfToolbarLayoutStep', function () {
  it('returns narrow before the toolbar width is known', function () {
    expect(
      resolvePdfToolbarLayoutStep({ currentStep: null, width: 0 })
    ).to.equal('narrow')
    expect(
      resolvePdfToolbarLayoutStep({ currentStep: null, width: Number.NaN })
    ).to.equal('narrow')
  })

  it('picks full-wide only when wide viewer controls fit', function () {
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: null,
        width: PDF_TOOLBAR_FULL_WIDE_MIN_WIDTH - 1,
      })
    ).to.equal('full')
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: null,
        width: PDF_TOOLBAR_FULL_WIDE_MIN_WIDTH,
      })
    ).to.equal('full-wide')
  })

  it('applies hysteresis when stepping back up across a threshold', function () {
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: 'compact',
        width: PDF_TOOLBAR_FULL_MIN_WIDTH,
      })
    ).to.equal('compact')
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: 'compact',
        width: PDF_TOOLBAR_FULL_MIN_WIDTH + PDF_TOOLBAR_MODE_HYSTERESIS - 1,
      })
    ).to.equal('compact')
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: 'compact',
        width: PDF_TOOLBAR_FULL_MIN_WIDTH + PDF_TOOLBAR_MODE_HYSTERESIS,
      })
    ).to.equal('full')
  })

  it('honors measured overflow widths (e.g. German/Hindi labels or zoom) with hysteresis', function () {
    const requiredWidths = { full: 520 }
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: 'full',
        width: 480,
        requiredWidths,
      })
    ).to.equal('compact')
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: 'compact',
        width: 520 + PDF_TOOLBAR_MODE_HYSTERESIS - 1,
        requiredWidths,
      })
    ).to.equal('compact')
    expect(
      resolvePdfToolbarLayoutStep({
        currentStep: 'compact',
        width: 520 + PDF_TOOLBAR_MODE_HYSTERESIS,
        requiredWidths,
      })
    ).to.equal('full')
  })

  it('steps down monotonically from full-wide to narrow', function () {
    expect(stepDownPdfToolbarLayout('full-wide')).to.equal('full')
    expect(stepDownPdfToolbarLayout('full')).to.equal('compact')
    expect(stepDownPdfToolbarLayout('compact')).to.equal('narrow')
    expect(stepDownPdfToolbarLayout('narrow')).to.equal('narrow')
  })
})
