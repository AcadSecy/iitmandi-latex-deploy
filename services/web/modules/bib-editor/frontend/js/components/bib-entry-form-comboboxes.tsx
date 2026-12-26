/** Entry-type and optional-field pickers, independent of draft and save state. */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { RefObject } from 'react'
import { useTranslation } from 'react-i18next'
import { BIBTEX_IDENTIFIER_REGEX } from '@shared/bibtex/bibtex-identifier.mts'
import { getAllEntryTypes } from '@shared/bibtex/entry-types.mts'
import OLButton from '@/shared/components/ol/ol-button'
import OLAutocomplete from '@/shared/components/ol/ol-autocomplete'
import MaterialIcon from '@/shared/components/material-icon'
import { NON_BIBLIOGRAPHY_ENTRY_TYPES } from '../utils/bib-constants'
import { OPTIONAL_FIELD_TAXONOMY } from '../utils/overleaf-type-map.ts'
import { fieldGroupLabel } from '../utils/bib-field-labels'

export const displayCustomType = (type: string) =>
  type.charAt(0).toUpperCase() + type.slice(1)

export type ComboboxMenuPosition = {
  left: number
  width?: number
  maxWidth: number
  maxHeight: number
  top?: number
  bottom?: number
}

const COMBOBOX_EDGE_MARGIN = 8
const COMBOBOX_GAP = 4
const COMBOBOX_MIN_HEIGHT = 120
const COMBOBOX_EXPAND_UP_THRESHOLD = 360

function readViewportBox() {
  const layoutHeight = typeof window !== 'undefined' ? window.innerHeight : 800
  const layoutWidth = typeof window !== 'undefined' ? window.innerWidth : 800
  const vv = typeof window !== 'undefined' ? window.visualViewport : null
  const valid =
    vv &&
    Number.isFinite(vv.offsetTop) &&
    Number.isFinite(vv.offsetLeft) &&
    Number.isFinite(vv.height) &&
    Number.isFinite(vv.width) &&
    vv.height > 0 &&
    vv.width > 0
  const top = valid ? vv.offsetTop : 0
  const left = valid ? vv.offsetLeft : 0
  const height = valid ? vv.height : layoutHeight
  const width = valid ? vv.width : layoutWidth
  return {
    top,
    left,
    width,
    height,
    bottom: top + height,
    right: left + width,
    layoutHeight,
  }
}

/**
 * Place a fixed-position bibliography picker inside the visual viewport so an
 * open phone keyboard or narrow screen cannot hide or clip the menu.
 */
export function computeComboboxPosition(
  rect: { left: number; top: number; bottom: number; width: number },
  options: { matchTriggerWidth?: boolean; preferExpandUp?: boolean } = {}
): ComboboxMenuPosition {
  const vp = readViewportBox()
  const maxWidth = Math.max(0, Math.floor(vp.width - 2 * COMBOBOX_EDGE_MARGIN))
  const width = options.matchTriggerWidth
    ? Math.max(0, Math.min(rect.width, maxWidth))
    : undefined
  const minLeft = vp.left + COMBOBOX_EDGE_MARGIN
  const rightLimit = vp.right - COMBOBOX_EDGE_MARGIN
  const estimatedWidth = width ?? Math.min(280, maxWidth)
  const left = Math.max(
    minLeft,
    Math.min(rect.left, rightLimit - estimatedWidth)
  )

  const spaceBelow =
    vp.bottom - rect.bottom - COMBOBOX_EDGE_MARGIN - COMBOBOX_GAP
  const spaceAbove = rect.top - vp.top - COMBOBOX_EDGE_MARGIN - COMBOBOX_GAP
  const expandUp = options.preferExpandUp
    ? spaceAbove >= COMBOBOX_MIN_HEIGHT || spaceAbove >= spaceBelow
    : spaceBelow < COMBOBOX_EXPAND_UP_THRESHOLD && spaceAbove > spaceBelow

  if (expandUp) {
    const minBottom = Math.max(
      COMBOBOX_EDGE_MARGIN,
      vp.layoutHeight - vp.bottom + COMBOBOX_EDGE_MARGIN
    )
    const maxBottom = Math.max(
      minBottom,
      vp.layoutHeight - vp.top - COMBOBOX_EDGE_MARGIN
    )
    const bottom = Math.max(
      minBottom,
      Math.min(maxBottom, vp.layoutHeight - rect.top + COMBOBOX_GAP)
    )
    const availableAbove =
      vp.layoutHeight - bottom - vp.top - COMBOBOX_EDGE_MARGIN
    return {
      left,
      ...(width !== undefined && { width }),
      maxWidth,
      maxHeight: Math.max(0, Math.floor(availableAbove)),
      bottom,
    }
  }
  const minTop = vp.top + COMBOBOX_EDGE_MARGIN
  const maxTop = Math.max(minTop, vp.bottom - COMBOBOX_EDGE_MARGIN)
  const top = Math.max(minTop, Math.min(maxTop, rect.bottom + COMBOBOX_GAP))
  const availableBelow = vp.bottom - top - COMBOBOX_EDGE_MARGIN
  return {
    left,
    ...(width !== undefined && { width }),
    maxWidth,
    maxHeight: Math.max(0, Math.floor(availableBelow)),
    top,
  }
}

/** Keep a fixed-position combobox aligned with its trigger while open. */
function useTrackMenuPosition(
  open: boolean,
  updatePosition: () => void,
  menuRef?: RefObject<HTMLDivElement | null>
) {
  useEffect(() => {
    if (!open) return
    const onScroll = (event: Event) => {
      // Scrolling the dropdown itself should not reposition its trigger.
      if (
        event.target instanceof Node &&
        menuRef?.current?.contains(event.target)
      )
        return
      updatePosition()
    }
    window.addEventListener('resize', updatePosition)
    window.addEventListener('scroll', onScroll, true)
    window.visualViewport?.addEventListener('resize', updatePosition)
    window.visualViewport?.addEventListener('scroll', updatePosition)
    return () => {
      window.removeEventListener('resize', updatePosition)
      window.removeEventListener('scroll', onScroll, true)
      window.visualViewport?.removeEventListener('resize', updatePosition)
      window.visualViewport?.removeEventListener('scroll', updatePosition)
    }
  }, [open, updatePosition, menuRef])
}

/** Searchable entry-type picker using the same autocomplete as Add field. */
export function BibEntryTypeCombobox({
  id,
  selected,
  currentType,
  entryTypes,
  onSelect,
}: {
  id: string
  selected: string
  currentType: string
  entryTypes: ReturnType<typeof getAllEntryTypes>
  onSelect: (type: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [position, setPosition] = useState<ComboboxMenuPosition | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  const updatePosition = useCallback(() => {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    setPosition(computeComboboxPosition(rect, { matchTriggerWidth: true }))
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    setPosition(null)
  }, [])

  useLayoutEffect(() => {
    if (open && position) inputRef.current?.focus()
  }, [open])

  useTrackMenuPosition(open, updatePosition, menuRef)

  const select = useCallback(
    (name: string) => {
      const type = name.trim().toLowerCase()
      if (!BIBTEX_IDENTIFIER_REGEX.test(type)) return
      if (NON_BIBLIOGRAPHY_ENTRY_TYPES.has(type)) return
      onSelect(type)
      close()
    },
    [close, onSelect]
  )

  const canCreate = useCallback(
    (name: string) => {
      const type = name.trim().toLowerCase()
      return (
        BIBTEX_IDENTIFIER_REGEX.test(type) &&
        !NON_BIBLIOGRAPHY_ENTRY_TYPES.has(type) &&
        type !== currentType &&
        !entryTypes.some(entryType => entryType.key === type)
      )
    },
    [currentType, entryTypes]
  )

  return (
    <div
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          close()
        }
      }}
      onKeyDown={event => {
        if (
          open &&
          event.key === 'Escape' &&
          !event.nativeEvent.isComposing &&
          event.keyCode !== 229 &&
          !event.metaKey &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.shiftKey
        ) {
          event.preventDefault()
          event.stopPropagation()
          close()
          buttonRef.current?.focus()
        }
      }}
    >
      <button
        id={id}
        ref={buttonRef}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        className="form-control text-start d-flex justify-content-between align-items-center w-100 entry-type-selector-btn"
        onClick={() => {
          if (open) close()
          else {
            updatePosition()
            setOpen(true)
          }
        }}
      >
        <span>{selected || t('select')}</span>
        <MaterialIcon type="keyboard_arrow_down" />
      </button>
      {open && position && (
        <div
          ref={menuRef}
          className={`button-autocomplete-container position-fixed rounded-1 shadow p-2${position.bottom !== undefined ? ' expand-up' : ''}`}
          style={position}
        >
          <OLAutocomplete
            items={[
              ...entryTypes.map(entryType => ({
                value: entryType.key,
                label: entryType.label,
              })),
              ...(currentType &&
              !entryTypes.some(entryType => entryType.key === currentType)
                ? [
                    {
                      value: currentType,
                      label: displayCustomType(currentType),
                    },
                  ]
                : []),
            ]}
            onChange={select}
            placeholder={t('enter_type')}
            label={t('entry_type')}
            showLabel={false}
            isOpen={open}
            allowCreate={canCreate}
            createOptionPrefix="+ Create"
            expandUp={position.bottom !== undefined}
            ref={inputRef}
          />
        </div>
      )}
    </div>
  )
}

/**
 * Upward-opening field picker. OLAutocomplete owns filtering, keyboard navigation,
 * highlighted-item state and create-item behavior; this wrapper owns the trigger,
 * fixed viewport positioning and which fields are offered for the current entry.
 */
export function BibAddFieldCombobox({
  placeholder,
  offered,
  standardFields,
  existingFields,
  onSelect,
}: {
  placeholder: string
  offered: string[]
  standardFields: string[]
  existingFields: string[]
  onSelect: (field: string) => void
}) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [menuPosition, setMenuPosition] = useState<ComboboxMenuPosition | null>(
    null
  )
  const buttonRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const filterInputRef = useRef<HTMLInputElement>(null)

  const items = useMemo(() => {
    const byField = new Set(offered)
    return OPTIONAL_FIELD_TAXONOMY.flatMap(group =>
      group.fields
        .filter(field => byField.has(field.field))
        .map(field => ({
          value: field.field,
          label: field.label,
          group: fieldGroupLabel(group.label, key => t(key)),
        }))
    )
  }, [offered, t])

  const standardFieldSet = useMemo(
    () => new Set(standardFields.map(field => field.toLowerCase())),
    [standardFields]
  )
  const existingFieldSet = useMemo(
    () => new Set(existingFields.map(field => field.toLowerCase())),
    [existingFields]
  )

  const canCreate = useCallback(
    (input: string) => {
      const name = input.trim()
      if (!BIBTEX_IDENTIFIER_REGEX.test(name)) return false
      const normalized = name.toLowerCase()
      return (
        !standardFieldSet.has(normalized) && !existingFieldSet.has(normalized)
      )
    },
    [existingFieldSet, standardFieldSet]
  )

  const updateMenuPosition = useCallback(() => {
    const button = buttonRef.current
    if (!button) return

    setMenuPosition(
      computeComboboxPosition(button.getBoundingClientRect(), {
        preferExpandUp: true,
      })
    )
  }, [])

  const close = useCallback(() => {
    setOpen(false)
    setMenuPosition(null)
  }, [])

  const openMenu = useCallback(() => {
    updateMenuPosition()
    setOpen(true)
  }, [updateMenuPosition])

  useTrackMenuPosition(open, updateMenuPosition, menuRef)

  const handleSelect = useCallback(
    (field: string) => {
      if (!field) {
        filterInputRef.current?.focus()
        return
      }

      onSelect(field)
      close()
    },
    [close, onSelect]
  )

  return (
    <div
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          close()
        }
      }}
      onKeyDown={event => {
        if (
          open &&
          event.key === 'Escape' &&
          !event.nativeEvent.isComposing &&
          event.keyCode !== 229 &&
          !event.metaKey &&
          !event.altKey &&
          !event.ctrlKey &&
          !event.shiftKey
        ) {
          event.preventDefault()
          event.stopPropagation()
          close()
          buttonRef.current?.focus()
        }
      }}
    >
      <OLButton
        ref={buttonRef}
        type="button"
        variant="secondary"
        size="sm"
        leadingIcon="add"
        aria-haspopup="listbox"
        aria-expanded={open}
        className="bibtex-add-field-button"
        onClick={() => (open ? close() : openMenu())}
      >
        {t('add_field')}
      </OLButton>

      {open && menuPosition !== null && (
        <div
          ref={menuRef}
          className={`button-autocomplete-container position-fixed rounded-1 shadow p-2${menuPosition.bottom !== undefined ? ' expand-up' : ''}`}
          style={
            menuPosition.bottom !== undefined
              ? {
                  top: 'auto',
                  bottom: menuPosition.bottom,
                  left: menuPosition.left,
                  maxWidth: menuPosition.maxWidth,
                  maxHeight: menuPosition.maxHeight,
                }
              : {
                  top: menuPosition.top,
                  bottom: 'auto',
                  left: menuPosition.left,
                  maxWidth: menuPosition.maxWidth,
                  maxHeight: menuPosition.maxHeight,
                }
          }
        >
          <OLAutocomplete
            key="optional-field-autocomplete"
            items={items}
            onChange={handleSelect}
            placeholder={placeholder}
            label={t('add_optional_field')}
            showLabel={false}
            allowCreate={canCreate}
            createOptionPrefix="+ Create"
            expandUp={menuPosition.bottom !== undefined}
            isOpen={open}
            ref={filterInputRef}
          />
        </div>
      )}
    </div>
  )
}
