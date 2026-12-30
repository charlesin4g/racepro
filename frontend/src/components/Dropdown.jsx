import { useEffect, useMemo, useRef, useState } from 'react'
import { IconCheck, IconChevronDown } from './Icons'

/**
 * 统一定制下拉菜单。
 * options: 字符串数组或 { value, label } 数组。
 * 支持点击外部关闭、上下键 / 回车 / Esc / Home / End 键盘操作，移动端以底部弹层呈现避免溢出。
 */
export default function Dropdown({ id, value, options, onChange, icon: Icon, label, align = 'left', ariaLabel, className = '', disabled = false, 'aria-invalid': ariaInvalid, 'aria-describedby': ariaDescribedBy }) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const optionRefs = useRef([])

  const items = useMemo(
    () => options.map((option) => (typeof option === 'string' ? { value: option, label: option } : option)),
    [options],
  )
  const selectedIndex = Math.max(0, items.findIndex((item) => item.value === value))
  const selectedLabel = items[selectedIndex]?.label ?? label ?? '请选择'
  const fieldLabel = ariaLabel || label
  const triggerLabel = fieldLabel ? `${fieldLabel}：${selectedLabel}` : selectedLabel

  useEffect(() => {
    if (!open) return undefined
    function handleOutside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  useEffect(() => {
    if (open) setActiveIndex(selectedIndex)
  }, [open, selectedIndex])

  useEffect(() => {
    if (open) optionRefs.current[activeIndex]?.focus()
  }, [open, activeIndex])

  function openMenu(index = selectedIndex) {
    if (disabled) return
    setActiveIndex(index)
    setOpen(true)
  }

  function closeMenu(focusTrigger = true) {
    setOpen(false)
    if (focusTrigger) triggerRef.current?.focus()
  }

  function choose(item) {
    onChange(item.value)
    closeMenu()
  }

  function handleTriggerKeyDown(event) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      openMenu()
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  function handleMenuKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex((i) => (i + 1) % items.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex((i) => (i - 1 + items.length) % items.length)
    } else if (event.key === 'Home') {
      event.preventDefault()
      setActiveIndex(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      setActiveIndex(items.length - 1)
    } else if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      choose(items[activeIndex])
    } else if (event.key === 'Escape') {
      event.preventDefault()
      closeMenu()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  return (
    <div ref={rootRef} className={`dropdown ${align === 'right' ? 'align-right' : ''} ${open ? 'open' : ''} ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        className="dropdown-trigger"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={triggerLabel}
        aria-invalid={ariaInvalid}
        aria-describedby={ariaDescribedBy}
        onClick={() => (open ? closeMenu(false) : openMenu())}
        onKeyDown={handleTriggerKeyDown}
      >
        {Icon && <Icon size={14} className="dd-leading" />}
        {label && <span className="filter-label">{label}</span>}
        <span className="dd-value">{selectedLabel}</span>
        <IconChevronDown size={12} className="dd-chevron" />
      </button>
      <div className="dropdown-menu" role="listbox" hidden={!open} onKeyDown={handleMenuKeyDown} aria-label={fieldLabel}>
        {items.map((item, index) => (
          <button
            key={item.value}
            ref={(node) => { optionRefs.current[index] = node }}
            type="button"
            role="option"
            aria-selected={item.value === value}
            className={`dropdown-option${index === activeIndex ? ' active' : ''}`}
            tabIndex={-1}
            onMouseEnter={() => setActiveIndex(index)}
            onClick={() => choose(item)}
          >
            {item.label}
            {item.value === value && <IconCheck size={13} className="dd-check" />}
          </button>
        ))}
      </div>
    </div>
  )
}
