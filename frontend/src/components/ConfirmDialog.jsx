import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { IconAlert } from './Icons'

/**
 * Reusable in-app confirmation dialog.
 * - role="alertdialog" with title + description
 * - initial focus on cancel, Tab trap, Esc close
 * - restores focus to the triggering element on close (unless disabled for confirm)
 */
export default function ConfirmDialog({
  open = true,
  id = 'confirm-dialog',
  title,
  description = '',
  confirmLabel = '确定',
  cancelLabel = '取消',
  danger = true,
  busy = false,
  restoreFocusOnConfirm = true,
  onConfirm,
  onCancel,
}) {
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const confirmedRef = useRef(false)
  const onConfirmRef = useRef(onConfirm)
  const onCancelRef = useRef(onCancel)
  const busyRef = useRef(busy)
  const restoreOnConfirmRef = useRef(restoreFocusOnConfirm)
  onConfirmRef.current = onConfirm
  onCancelRef.current = onCancel
  busyRef.current = busy
  restoreOnConfirmRef.current = restoreFocusOnConfirm

  useEffect(() => {
    if (!open) return undefined
    confirmedRef.current = false
    const hasDom = typeof document !== 'undefined'
    const previousFocus = hasDom ? document.activeElement : null
    const dialog = dialogRef.current
    let previousBodyOverflow = ''
    let previousRootOverflow = ''
    if (hasDom) {
      const target = cancelRef.current && !cancelRef.current.disabled ? cancelRef.current : dialog
      if (target && typeof target.focus === 'function') target.focus()
      previousBodyOverflow = document.body.style.overflow
      previousRootOverflow = document.documentElement ? document.documentElement.style.overflow : ''
      document.body.style.overflow = 'hidden'
      if (document.documentElement) document.documentElement.style.overflow = 'hidden'
    }
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        if (!busyRef.current) onCancelRef.current?.()
        return
      }
      if (event.key !== 'Tab') {
        if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(event.key)) event.stopPropagation()
        return
      }
      event.stopPropagation()
      if (!dialog) return
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.getAttribute('aria-hidden') !== 'true')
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
      const shouldRestore = confirmedRef.current ? restoreOnConfirmRef.current : true
      if (hasDom && shouldRestore && previousFocus?.isConnected && !previousFocus.disabled && typeof previousFocus.focus === 'function') {
        previousFocus.focus()
      }
    }
  }, [open])

  if (!open) return null

  const titleId = `${id}-title`
  const descriptionId = `${id}-description`
  const content = (
    <div
      className="login-overlay confirm-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel?.()
      }}
    >
      <div
        className="login-dialog confirm-dialog"
        ref={dialogRef}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <div className="confirm-dialog-head">
          {danger && (
            <span className="confirm-dialog-icon" aria-hidden="true">
              <IconAlert size={18} />
            </span>
          )}
          <h2 id={titleId}>{title}</h2>
        </div>
        {description && <p id={descriptionId} className="confirm-dialog-desc">{description}</p>}
        <div className="confirm-dialog-actions">
          <button
            type="button"
            className="btn"
            ref={cancelRef}
            onClick={() => onCancel?.()}
            disabled={busy}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn${danger ? ' danger' : ' primary'}`}
            onClick={() => {
              confirmedRef.current = true
              return onConfirm?.()
            }}
            disabled={busy}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  )

  if (typeof document === 'undefined' || !document.body) return content
  return createPortal(content, document.body)
}
