export type PdfToolbarMode = 'full' | 'compact' | 'narrow'

// Internal 4-step progression so wide viewer controls (prev/next, page input,
// zoom +/-) drop to the compact viewer controls menu before Logs/Download move
// into the single toolbar overflow menu.
export type PdfToolbarLayoutStep = 'full-wide' | 'full' | 'compact' | 'narrow'

export type PdfToolbarLayoutOptions = {
  showCompileTimer?: boolean
  showSwitchToEditor?: boolean
  showDetachedSynctex?: boolean
}

export type PdfToolbarRequiredWidths = Partial<
  Record<Exclude<PdfToolbarLayoutStep, 'narrow'>, number>
>

// Minimum pane widths computed from stylesheet sizes, padding and gaps:
// - Recompile group: 4 margin-left + ~98 Recompile + 26 split toggle = 128 px
// - Reserved space for a small "Draft" mark beside Recompile: 4 gap + 48 = 52 px
// - File label gaps when truncated to 0 px: 4 + 4 = 8 px
// - Logs button: 24 px + 4 gap = 28 px (plus 16 px headroom for a 2-digit badge)
// - Download button: 24 px + 4 gap = 28 px
// - Right small controls (Bookmarks 24 + Search 24 + Theme 24 + gap 8 + Zoom 60
//   + gap 8 + More 24 + controls margin-right 4 + toolbar padding-right 6) = 182 px
// Full: 128 + 52 + 8 + 28 + 16 + 28 + 182 = 442 px -> 454 px threshold.
// Full-wide adds ~180 px for inline prev/next, page input and zoom +/- buttons.
// Compact: 128 + 52 + 8 + Zoom 60 + gap 4 + More 44 + margin 4 + pad 6 = 306 px -> 310 px threshold.
// Narrow (< 310 px): Recompile + Draft (180) + More with badge (38) + margin 4 + pad 6 = 228 px.
export const PDF_TOOLBAR_FULL_WIDE_MIN_WIDTH = 634
export const PDF_TOOLBAR_FULL_MIN_WIDTH = 454
export const PDF_TOOLBAR_COMPACT_MIN_WIDTH = 310
export const PDF_TOOLBAR_COMPILE_TIMER_WIDTH = 80
export const PDF_TOOLBAR_SWITCH_TO_EDITOR_WIDTH = 150
export const PDF_TOOLBAR_DETACHED_SYNCTEX_WIDTH = 130
export const PDF_TOOLBAR_MODE_HYSTERESIS = 16

const LAYOUT_ORDER: Exclude<PdfToolbarLayoutStep, 'narrow'>[] = [
  'full-wide',
  'full',
  'compact',
]

const STEP_THRESHOLDS: Record<
  Exclude<PdfToolbarLayoutStep, 'narrow'>,
  number
> = {
  'full-wide': PDF_TOOLBAR_FULL_WIDE_MIN_WIDTH,
  full: PDF_TOOLBAR_FULL_MIN_WIDTH,
  compact: PDF_TOOLBAR_COMPACT_MIN_WIDTH,
}

function getReservedWidth(options: PdfToolbarLayoutOptions): number {
  return (
    (options.showCompileTimer ? PDF_TOOLBAR_COMPILE_TIMER_WIDTH : 0) +
    (options.showSwitchToEditor ? PDF_TOOLBAR_SWITCH_TO_EDITOR_WIDTH : 0) +
    (options.showDetachedSynctex ? PDF_TOOLBAR_DETACHED_SYNCTEX_WIDTH : 0)
  )
}

export function getPdfToolbarMode(
  toolbarWidth: number,
  options: PdfToolbarLayoutOptions = {}
): PdfToolbarMode {
  if (!Number.isFinite(toolbarWidth) || toolbarWidth <= 0) {
    return 'narrow'
  }
  const available = toolbarWidth - getReservedWidth(options)

  if (available >= PDF_TOOLBAR_FULL_MIN_WIDTH) {
    return 'full'
  }
  if (available >= PDF_TOOLBAR_COMPACT_MIN_WIDTH) {
    return 'compact'
  }
  return 'narrow'
}

export function stepDownPdfToolbarLayout(
  step: PdfToolbarLayoutStep
): PdfToolbarLayoutStep {
  if (step === 'full-wide') return 'full'
  if (step === 'full') return 'compact'
  return 'narrow'
}

export function pdfToolbarStepToMode(
  step: PdfToolbarLayoutStep
): PdfToolbarMode {
  return step === 'full-wide' ? 'full' : step
}

export function resolvePdfToolbarLayoutStep({
  currentStep,
  width,
  requiredWidths = {},
  options = {},
}: {
  currentStep: PdfToolbarLayoutStep | null
  width: number
  requiredWidths?: PdfToolbarRequiredWidths
  options?: PdfToolbarLayoutOptions
}): PdfToolbarLayoutStep {
  if (!Number.isFinite(width) || width <= 0) {
    return 'narrow'
  }
  const reserved = getReservedWidth(options)
  const currentRank =
    currentStep === null
      ? Number.POSITIVE_INFINITY
      : [...LAYOUT_ORDER, 'narrow'].indexOf(currentStep)

  for (let i = 0; i < LAYOUT_ORDER.length; i++) {
    const step = LAYOUT_ORDER[i]
    const measured = requiredWidths[step]
    const minWidth =
      measured !== undefined ? measured : STEP_THRESHOLDS[step] + reserved
    // Only require hysteresis when stepping up from a narrower layout so
    // sitting near a threshold cannot oscillate back and forth.
    const needsHysteresis = currentStep !== null && i < currentRank
    const threshold = needsHysteresis
      ? minWidth + PDF_TOOLBAR_MODE_HYSTERESIS
      : minWidth
    if (width >= threshold) {
      return step
    }
  }
  return 'narrow'
}
