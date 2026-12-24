import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Glass } from 'glisse'
import { IconLogo } from './Icons'
import { useMobileAuth } from '../auth'

const MENU_ITEMS = [
  { key: 'classic', label: '经典主题', theme: 'classic' },
  { key: 'trail', label: '山野日历', theme: 'trail' },
]

function MobileAccountMenu() {
  const { isLoggedIn, role, theme, setTheme, logout } = useMobileAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    function onOutside(event) {
      if (!panelRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target))
        setOpen(false)
    }
    function onEscape(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onEscape)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onEscape)
    }
  }, [open])

  async function choose(action, close = true) {
    if (close) setOpen(false)
    try { await action() } catch { /* keep current view */ }
  }

  return (
    <div className="mobile-account">
      <button
        ref={triggerRef}
        type="button"
        className="mobile-account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="账号与主题菜单"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="mobile-account-dot" aria-hidden="true" />
        <span>{isLoggedIn ? (role === 'admin' ? '管理员' : '跑者') : '访客'}</span>
      </button>
      {open && createPortal(
        <div className="mobile-account-scrim" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false)
        }}>
          <div ref={panelRef} className="mobile-account-panel" role="menu" aria-label="账号与主题菜单">
            <div className="mobile-account-panel-head">账号与主题</div>
            {isLoggedIn ? (
              <>
                {role === 'admin' && (
                  <a role="menuitem" className="mobile-account-item" href="/admin/" onClick={() => setOpen(false)}>
                    赛事管理
                  </a>
                )}
                <button type="button" role="menuitem" className="mobile-account-item danger"
                  onClick={() => choose(async () => { await logout(); navigate('/') })}>
                  退出登录
                </button>
              </>
            ) : (
              <>
                <button type="button" role="menuitem" className="mobile-account-item"
                  onClick={() => choose(() => navigate('/login'))}>
                  登录
                </button>
                <button type="button" role="menuitem" className="mobile-account-item"
                  onClick={() => choose(() => navigate('/register'))}>
                  注册跑者账号
                </button>
              </>
            )}
            <div className="mobile-account-divider" role="separator" />
            {MENU_ITEMS.map((item) => (
              <button
                key={item.key}
                type="button"
                role="menuitemradio"
                aria-checked={theme === item.theme}
                className="mobile-account-item"
                onClick={() => choose(() => setTheme(item.theme), false)}
              >
                <span>{item.label}</span>
                {theme === item.theme && <span aria-hidden="true">✓</span>}
              </button>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}


export default MobileAccountMenu
