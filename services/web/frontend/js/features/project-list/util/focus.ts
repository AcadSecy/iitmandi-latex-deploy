function isElementVisible(element: HTMLElement | null): element is HTMLElement {
  if (!element || !element.isConnected) {
    return false
  }
  let current: HTMLElement | null = element
  while (current) {
    if (current.hasAttribute('hidden')) {
      return false
    }
    const style = window.getComputedStyle(current)
    if (style.display === 'none' || style.visibility === 'hidden') {
      return false
    }
    current = current.parentElement
  }
  return true
}

function getRowFocusTarget(row: HTMLElement | null): HTMLElement | null {
  if (!row) {
    return null
  }
  const checkbox = row.querySelector<HTMLInputElement>('input[type="checkbox"]')
  if (isElementVisible(checkbox)) {
    return checkbox
  }
  const link = row.querySelector<HTMLAnchorElement>('a[href^="/project/"]')
  if (isElementVisible(link)) {
    return link
  }
  return null
}

export function getMainHeadingFocusTarget(): HTMLElement | null {
  const heading = document.getElementById('main-content')
  return isElementVisible(heading) ? heading : null
}

/**
 * Pick where focus should land after removing one or more project rows
 * (for example after Archive or Trash). Call before the rows unmount.
 */
export function findNextProjectFocusTarget(
  removedProjectIds: Iterable<string>
): HTMLElement | null {
  const removed = new Set(removedProjectIds)
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>(
      'tr.project-list-row[data-project-id]'
    )
  ).filter(row => isElementVisible(row))
  const firstRemovedIndex = rows.findIndex(row =>
    removed.has(row.dataset.projectId ?? '')
  )
  if (firstRemovedIndex === -1) {
    return getMainHeadingFocusTarget()
  }
  for (let i = firstRemovedIndex + 1; i < rows.length; i++) {
    if (!removed.has(rows[i].dataset.projectId ?? '')) {
      const target = getRowFocusTarget(rows[i])
      if (target) return target
    }
  }
  for (let i = firstRemovedIndex - 1; i >= 0; i--) {
    if (!removed.has(rows[i].dataset.projectId ?? '')) {
      const target = getRowFocusTarget(rows[i])
      if (target) return target
    }
  }
  return getMainHeadingFocusTarget()
}

export function findProjectFocusTarget(projectId: string): HTMLElement | null {
  const rows = Array.from(
    document.querySelectorAll<HTMLElement>(
      'tr.project-list-row[data-project-id]'
    )
  )
  const row = rows.find(r => r.dataset.projectId === projectId) ?? null
  if (row) {
    const actionsBtn = document.getElementById(
      `project-actions-dropdown-toggle-btn-${projectId}`
    )
    if (isElementVisible(actionsBtn)) {
      return actionsBtn
    }
    const target = getRowFocusTarget(row)
    if (target) return target
  }
  return getMainHeadingFocusTarget()
}

export function findTagFocusTarget(
  tagId: string,
  removed = false
): HTMLElement | null {
  if (!removed) {
    const toggle = document.getElementById(`${tagId}-dropdown-toggle`)
    if (isElementVisible(toggle)) {
      return toggle
    }
  }
  const tagItems = Array.from(
    document.querySelectorAll<HTMLElement>('li.tag[data-tag-id]')
  ).filter(item => isElementVisible(item))
  const index = tagItems.findIndex(item => item.dataset.tagId === tagId)
  if (index !== -1) {
    const nextItem = tagItems[index + 1] ?? tagItems[index - 1]
    const nextBtn = nextItem?.querySelector<HTMLElement>('button.tag-name')
    if (isElementVisible(nextBtn)) {
      return nextBtn
    }
  }
  const newTagBtn = document.querySelector<HTMLElement>('button.tag-name')
  if (isElementVisible(newTagBtn)) {
    return newTagBtn
  }
  const navDropdown = document.getElementById(
    'projects-types-dropdown-toggle-btn'
  )
  if (isElementVisible(navDropdown)) {
    return navDropdown
  }
  return getMainHeadingFocusTarget()
}

/**
 * Move focus after a dialog closes and focus-trap's deferred returnFocus runs.
 */
export function scheduleFocus(getTarget: () => HTMLElement | null): void {
  window.requestAnimationFrame(() => {
    window.setTimeout(() => {
      const target = getTarget()
      if (target && target.isConnected) {
        target.focus()
      }
    }, 0)
  })
}
