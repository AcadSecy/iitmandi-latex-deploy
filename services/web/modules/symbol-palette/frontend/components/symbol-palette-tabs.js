import PropTypes from 'prop-types'
import { useRef } from 'react'


export default function SymbolPaletteTabs({
  categories,
  activeCategoryId,
  setActiveCategoryId,
  disabled = false,
}) {

  const buttonRefs = useRef([])
  const focusTab = (index) => {
    setActiveCategoryId(categories[index].id)
    buttonRefs.current[index]?.focus()
  }

  const handleKeyDown = (e, index) => {
    if (
      disabled ||
      categories.length === 0 ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      e.shiftKey
    ) {
      return
    }
    switch (e.key) {
      case 'ArrowRight':
        e.preventDefault()
        focusTab((index + 1) % categories.length)
        break
      case 'ArrowLeft':
        e.preventDefault()
        focusTab((index - 1 + categories.length) % categories.length)
        break
      case 'Home':
      case 'PageUp':
        e.preventDefault()
        focusTab(0)
        break
      case 'End':
      case 'PageDown':
        e.preventDefault()
        focusTab(categories.length - 1)
        break
      default:
        break
    }
  }

  return (
    <div
      role="tablist"
      aria-label="Symbol Categories"
      className="symbol-palette-tab-list"
    >
      {categories.map((category, index) => {
        const selected = activeCategoryId === category.id
        return (
          <button
            key={category.id}
            role="tab"
            type="button"
            className="symbol-palette-tab"
            id={`symbol-palette-tab-${category.id}`}
            aria-controls={`symbol-palette-panel-${category.id}`}
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            ref={(el) => (buttonRefs.current[index] = el)}
            disabled={disabled}
            onClick={() => setActiveCategoryId(category.id)}
            onKeyDown={(e) => handleKeyDown(e, index)}
          >
            {category.label}
          </button>
        )
      })}
    </div>
  )
}

SymbolPaletteTabs.propTypes = {
  categories: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
  })).isRequired,
  activeCategoryId: PropTypes.string.isRequired,
  setActiveCategoryId: PropTypes.func.isRequired,
  disabled: PropTypes.bool,
}
