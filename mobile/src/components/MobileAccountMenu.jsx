import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { Capacitor } from '@capacitor/core'
import { useMobileAuth } from '../auth'
import { DATA_MIGRATION_ROUTE, countLocalMyRaces } from '../myRaces'
import { useMyRacesState } from '../myRacesStore'

const ITEM_SELECTOR = '[role="menuitem"], [role="menuitemradio"]'

function MobileAccountMenu() {
  const { isLoggedIn, role, logout } = useMobileAuth()
  const { migrationStatus } = useMyRacesState()
  const localCount = countLocalMyRaces()
  const showMigrationEntry = isLoggedIn && migrationStatus?.migrated !== true
  const navigate = useNavigate()
  const isNative = Capacitor.isNativePlatform()
  const menuId = useId()
  const [open, setOpen] = useState(false)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    const panel = panelRef.current
    const items = () => Array.from(panel?.querySelectorAll(ITEM_SELECTOR) || [])
    items()[0]?.focus()

    function onOutside(event) {
      if (!panelRef.current?.contains(event.target) && !triggerRef.current?.contains(event.target))
        setOpen(false)
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
        return
      }
      const list = items()
      if (!list.length) return
      const current = list.indexOf(document.activeElement)
      if (event.key === 'ArrowDown') {
        event.preventDefault()
        list[(current + 1) % list.length]?.focus()
      } else if (event.key === 'ArrowUp') {
        event.preventDefault()
        list[(current - 1 + list.length) % list.length]?.focus()
      } else if (event.key === 'Home') {
        event.preventDefault()
        list[0]?.focus()
      } else if (event.key === 'End') {
        event.preventDefault()
        list[list.length - 1]?.focus()
      } else if (event.key === 'Tab') {
        event.preventDefault()
        const step = event.shiftKey ? -1 : 1
        list[(current + step + list.length) % list.length]?.focus()
      }
    }
    document.addEventListener('mousedown', onOutside)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onOutside)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  async function choose(action, close = true) {
    if (close) setOpen(false)
    try { await action() } catch { /* keep current view */ }
    if (close) {
      window.setTimeout(() => {
        if (document.activeElement === document.body) triggerRef.current?.focus()
      }, 0)
    }
  }

  return (
    <div className="mobile-account">
      <button
        ref={triggerRef}
        type="button"
        className="mobile-account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label="账号菜单"
        onClick={() => setOpen((v) => !v)}
      >
        <span className="mobile-account-dot" aria-hidden="true" />
        <span>{isLoggedIn ? (role === 'admin' ? '管理员' : '跑者') : '访客'}</span>
      </button>
      {open && createPortal(
        <div className="mobile-account-scrim" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setOpen(false)
        }}>
          <div ref={panelRef} id={menuId} className="mobile-account-panel" role="menu" aria-label="账号菜单">
            <div className="mobile-account-panel-head">账号</div>
            {isLoggedIn ? (
              <>
                {role === 'admin' && !isNative && (
                  <a
                    role="menuitem"
                    className="mobile-account-item"
                    href="/admin/"
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={() => setOpen(false)}
                  >
                    赛事管理
                  </a>
                )}
                <button type="button" role="menuitem" className="mobile-account-item"
                  onClick={() => choose(() => navigate('/profile'))}>
                  个人资料
                </button>
                <button type="button" role="menuitem" className="mobile-account-item"
                  onClick={() => choose(() => navigate('/gear'))}>
                  装备管理
                </button>
                <button type="button" role="menuitem" className="mobile-account-item"
                  onClick={() => choose(() => navigate('/settings'))}>
                  设置
                </button>
                <button type="button" role="menuitem" className="mobile-account-item"
                  onClick={() => choose(() => navigate('/releases'))}>
                  版本说明
                </button>
                {showMigrationEntry && (
                  <button
                    type="button"
                    role="menuitem"
                    className="mobile-account-item"
                    onClick={() => choose(() => navigate(DATA_MIGRATION_ROUTE))}
                  >
                    <span>本地数据迁移</span>
                    {localCount > 0 && (
                      <span className="mobile-account-meta">{localCount} 条本机记录</span>
                    )}
                  </button>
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
          </div>
        </div>,
        document.body,
      )}
    </div>
  )
}

export default MobileAccountMenu
