import { useEffect, useRef } from 'react'

/**
 * 管理端列表共用分页栏。
 * 翻页只更新表格数据，不移动页面滚动：
 * - 按钮始终是 type="button"，不会提交表单或触发整页跳转；
 * - 加载期间不禁用翻页按钮，触发按钮保持可用与焦点；
 * - 目标页到达边界使触发按钮禁用时，用 preventScroll 把焦点交给表格容器；
 * - 页码与总数放在 polite 的 status 区域，翻页后由读屏播报。
 */
export default function Pagination({
  label,
  status,
  prevDisabled = false,
  nextDisabled = false,
  loading = false,
  onPrev,
  onNext,
  fallbackFocusRef,
}) {
  const prevRef = useRef(null)
  const nextRef = useRef(null)
  const pendingRef = useRef(null)

  function focusWithoutScroll(element) {
    if (element && typeof element.focus === 'function') {
      element.focus({ preventScroll: true })
    }
  }

  function navigate(direction) {
    const button = direction === 'prev' ? prevRef.current : nextRef.current
    focusWithoutScroll(button)
    pendingRef.current = direction
    if (direction === 'prev') onPrev?.()
    else onNext?.()
  }

  useEffect(() => {
    const direction = pendingRef.current
    if (!direction) return
    const button = direction === 'prev' ? prevRef.current : nextRef.current
    const active = typeof document === 'undefined' ? null : document.activeElement
    if (button && !button.disabled) {
      if (loading) return
      pendingRef.current = null
      if (!active || active === document.body) focusWithoutScroll(button)
      return
    }
    pendingRef.current = null
    // 翻到首/末页时触发按钮会按规范禁用；若焦点因此丢失，则无滚动地落到表格容器。
    if (!active || active === document.body || active === button) {
      focusWithoutScroll(fallbackFocusRef?.current)
    }
  }, [loading, prevDisabled, nextDisabled, fallbackFocusRef, status])

  return (
    <nav className="race-records-pagination" aria-label={label}>
      <span role="status" aria-live="polite" aria-atomic="true">
        {status}
      </span>
      <div className="pagination-actions">
        <button
          ref={prevRef}
          type="button"
          className="btn sm"
          disabled={prevDisabled}
          onClick={() => navigate('prev')}
        >
          上一页
        </button>
        <button
          ref={nextRef}
          type="button"
          className="btn sm"
          disabled={nextDisabled}
          onClick={() => navigate('next')}
        >
          下一页
        </button>
      </div>
    </nav>
  )
}
