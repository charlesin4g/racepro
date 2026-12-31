import { useEffect, useId, useRef } from 'react'
import { createPortal } from 'react-dom'

// 移动端二次确认弹窗（例如移出个人赛事）：默认焦点在「取消」，Esc 关闭，Tab 在弹窗内循环。
export default function MobileConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '确认',
  cancelLabel = '取消',
  danger = false,
  onConfirm,
  onCancel,
}) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogRef = useRef(null)
  const cancelRef = useRef(null)
  const confirmRef = useRef(null)
  const onCancelRef = useRef(onCancel)
  onCancelRef.current = onCancel

  useEffect(() => {
    if (!open) return undefined
    const previousFocus = document.activeElement
    cancelRef.current?.focus()

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onCancelRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const buttons = [cancelRef.current, confirmRef.current].filter(Boolean)
      if (!buttons.length) return
      const current = buttons.indexOf(document.activeElement)
      event.preventDefault()
      const step = event.shiftKey ? -1 : 1
      buttons[(current + step + buttons.length) % buttons.length]?.focus()
    }

    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      if (previousFocus && typeof previousFocus.focus === 'function' && previousFocus.isConnected)
        previousFocus.focus()
    }
  }, [open])

  if (!open) return null

  return createPortal(
    <div
      className="mobile-confirm-scrim"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel?.()
      }}
    >
      <div
        ref={dialogRef}
        className="mobile-confirm-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
      >
        <h2 id={titleId} className="mobile-confirm-title">{title}</h2>
        <p id={descriptionId} className="mobile-confirm-desc">{description}</p>
        <div className="mobile-confirm-actions">
          <button
            ref={cancelRef}
            type="button"
            className="mobile-btn"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button
            ref={confirmRef}
            type="button"
            className={`mobile-btn ${danger ? 'is-danger-solid' : 'is-primary'}`}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
