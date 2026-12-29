import { useState, useEffect, RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { useRefWithAutoFocus } from '../../../../shared/hooks/use-ref-with-auto-focus'
import { useFileTreeActionable } from '../../contexts/file-tree-actionable'

function FileTreeItemName({
  name,
  isSelected,
  setIsDraggable,
}: {
  name: string
  isSelected: boolean
  setIsDraggable: (isDraggable: boolean) => void
}) {
  const { isRenaming, finishRenaming, error, cancel } = useFileTreeActionable()

  const isRenamingEntity = isRenaming && isSelected && !error

  useEffect(() => {
    setIsDraggable(!isRenamingEntity)
  }, [setIsDraggable, isRenamingEntity])

  if (isRenamingEntity) {
    return (
      <InputName
        initialValue={name}
        finishRenaming={finishRenaming}
        cancel={cancel}
      />
    )
  }
  return <DisplayName name={name} />
}

// Runs of right-to-left letters (Hebrew, Arabic and their presentation
// forms), with any spaces, hyphens, underscores, dots, joiners or right-to-left
// marks between them, and any right-to-left marks at either edge, so
// "ملف-جديد" and "کتاب‌خانه" stay one run and keep their reading order
const RTL_CHAR = '[\\u0590-\\u08FF\\uFB1D-\\uFDFF\\uFE70-\\uFEFF]'
const RTL_RUN = new RegExp(
  `(\\u200F*${RTL_CHAR}+(?:[\\s._\\u200C\\u200D\\u200F-]+${RTL_CHAR}+)*\\u200F*)`
)

// Split a name so each right-to-left run can be isolated: otherwise the
// browser moves a following "-2" before the run, showing "notes-ملاحظات-2.tex"
// as "notes-2-ملاحظات.tex". Odd indexes are the right-to-left runs.
export function splitRtlRuns(name: string) {
  return name.split(RTL_RUN)
}

function DisplayName({ name }: { name: string }) {
  return (
    <div className="item-name">
      <span>
        {splitRtlRuns(name).map((part, i) =>
          i % 2 ? <bdi key={i}>{part}</bdi> : part
        )}
      </span>
    </div>
  )
}

function InputName({
  initialValue,
  finishRenaming,
  cancel,
}: {
  initialValue: string
  finishRenaming: (value: string) => void
  cancel: () => void
}) {
  const { t } = useTranslation()
  const [value, setValue] = useState(initialValue)

  // The react-bootstrap Dropdown re-focuses on the Dropdown.Toggle
  // after a menu item is clicked, following the ARIA authoring practices:
  // https://www.w3.org/TR/wai-aria-practices/examples/menu-button/menu-button-links.html
  // To improve UX, we want to auto-focus to the input when renaming. We use
  // requestAnimationFrame to immediately move focus to the input after it is
  // shown
  const { autoFocusedRef } = useRefWithAutoFocus()

  function handleFocus(ev: React.FocusEvent<HTMLInputElement>) {
    const lastDotIndex = ev.target.value.lastIndexOf('.')
    ev.target.setSelectionRange(0, lastDotIndex)
  }

  function handleChange(ev: React.ChangeEvent<HTMLInputElement>) {
    setValue(ev.target.value)
  }

  function handleKeyDown(ev: React.KeyboardEvent<HTMLInputElement>) {
    if (ev.nativeEvent.isComposing || ev.keyCode === 229) {
      return
    }
    if (ev.key === 'Enter') {
      finishRenaming(value)
    }
    if (ev.key === 'Escape') {
      cancel()
    }
  }

  function handleBlur() {
    finishRenaming(value)
  }

  return (
    <span className="rename-input">
      <input
        type="text"
        aria-label={t('rename')}
        value={value}
        onKeyDown={handleKeyDown}
        onChange={handleChange}
        onBlur={handleBlur}
        onFocus={handleFocus}
        ref={autoFocusedRef as RefObject<HTMLInputElement>}
      />
    </span>
  )
}

export default FileTreeItemName
