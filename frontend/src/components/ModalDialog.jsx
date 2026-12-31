import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconX } from './Icons'

// 可复用的模态弹层：role="dialog" + aria-modal、初始聚焦、Tab 圈闭、Esc 关闭、关闭归还焦点与滚动锁。
export default function ModalDialog({
  open = false,
  id = 'decision-dialog',
  title,
  description = '',
  onClose,
  className = '',
  busy = false,
  children,
  initialFocusRef = null,
}) {
  const dialogRef = useRef(null)
  const onCloseRef = useRef(onClose)
  const busyRef = useRef(busy)
  onCloseRef.current = onClose
  busyRef.current = busy

  useEffect(() => {
    if (!open) return undefined
    const hasDom = typeof document !== 'undefined' && Boolean(document.body)
    const previousFocus = hasDom ? document.activeElement : null
    const dialog = dialogRef.current
    let previousBodyOverflow = ''
    let previousRootOverflow = ''
    if (hasDom) {
      const initial = initialFocusRef?.current || dialog
      if (initial && typeof initial.focus === 'function') initial.focus()
      previousBodyOverflow = document.body.style.overflow
      previousRootOverflow = document.documentElement ? document.documentElement.style.overflow : ''
      document.body.style.overflow = 'hidden'
      if (document.documentElement) document.documentElement.style.overflow = 'hidden'
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!busyRef.current) onCloseRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      event.stopPropagation()
      if (!dialog) return
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((node) => node.getAttribute('aria-hidden') !== 'true')
      if (!controls.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    if (hasDom) document.addEventListener('keydown', onKeyDown, true)
    return () => {
      if (hasDom) {
        document.removeEventListener('keydown', onKeyDown, true)
        document.body.style.overflow = previousBodyOverflow
        if (document.documentElement) document.documentElement.style.overflow = previousRootOverflow
      }
      if (hasDom && previousFocus?.isConnected && !previousFocus.disabled && typeof previousFocus.focus === 'function') {
        previousFocus.focus()
      }
    }
  }, [open, initialFocusRef])

  if (!open) return null
  const titleId = `${id}-title`
  const descriptionId = description ? `${id}-description` : undefined
  const content = (
    <div
      className="login-overlay decision-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onClose?.()
      }}
    >
      <div
        id={id}
        ref={dialogRef}
        className={`login-dialog decision-dialog${className ? ` ${className}` : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        tabIndex={-1}
      >
        <div className="decision-dialog-head">
          <div>
            <h2 id={titleId}>{title}</h2>
            {description && <p id={descriptionId} className="decision-dialog-desc">{description}</p>}
          </div>
          <button type="button" className="decision-dialog-close" aria-label="关闭弹层" disabled={busy} onClick={() => { if (!busy) onClose?.() }}>
            <IconX size={18} aria-hidden="true" />
          </button>
        </div>
        {children}
      </div>
    </div>
  )
  if (typeof document === 'undefined' || !document.body) return content
  return createPortal(content, document.body)
}
