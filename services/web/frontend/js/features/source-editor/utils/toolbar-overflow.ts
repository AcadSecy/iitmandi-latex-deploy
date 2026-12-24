export type OverflowItemElement = {
  dataset: { overflow?: string }
  hasAttribute: (name: string) => boolean
  classList: {
    add: (token: string) => void
    remove: (token: string) => void
  }
}

export type ToolbarOverflowResult = {
  overflowedItems: Set<string>
  compact: boolean
}

export function areOverflowSetsEqual(a: Set<string>, b: Set<string>): boolean {
  if (a.size !== b.size) {
    return false
  }
  for (const item of a) {
    if (!b.has(item)) {
      return false
    }
  }
  return true
}

// Hides toolbar groups right-to-left until the toolbar fits its pane width.
// Regular groups overflow first; if the pane still overflows (for example on
// a narrow tablet, with Hindi labels, or with Switch to PDF / Download file
// visible), compact mode collapses secondary labels before hiding
// data-overflow-mobile groups (Search, Formatting, Undo/Redo) in a second pass.
export function computeToolbarOverflow(
  buttonGroups: OverflowItemElement[],
  isOverflowing: () => boolean,
  setCompact: (compact: boolean) => void
): ToolbarOverflowResult {
  const overflowedItems = new Set<string>()
  const reversed = [...buttonGroups].reverse()

  setCompact(false)
  for (const buttonGroup of reversed) {
    buttonGroup.classList.remove('overflow-hidden')
  }

  for (const buttonGroup of reversed) {
    if (buttonGroup.hasAttribute('data-overflow-mobile')) {
      continue
    }
    if (!isOverflowing()) {
      return { overflowedItems, compact: false }
    }
    const groupId = buttonGroup.dataset.overflow
    if (groupId) {
      overflowedItems.add(groupId)
      buttonGroup.classList.add('overflow-hidden')
    }
  }

  if (!isOverflowing()) {
    return { overflowedItems, compact: false }
  }

  setCompact(true)

  for (const buttonGroup of reversed) {
    if (!buttonGroup.hasAttribute('data-overflow-mobile')) {
      continue
    }
    if (!isOverflowing()) {
      return { overflowedItems, compact: true }
    }
    const groupId = buttonGroup.dataset.overflow
    if (groupId) {
      overflowedItems.add(groupId)
      buttonGroup.classList.add('overflow-hidden')
    }
  }

  return { overflowedItems, compact: true }
}
