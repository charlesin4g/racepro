import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation } from 'react-router-dom'
import { IconEdit, IconLogout, IconSettings, IconShield, IconStar } from './Icons'
import { useApp } from '../context/AppContext'
import { avatarInitial, avatarSrc } from '../data/profile'
import { ROLES, ROUTES } from '../data/roles'

/**
 * 登录后的个人头像菜单（操作菜单，非 select 下拉框）。
 * 支持键盘上下键 / Home / End / Enter / Space / Escape / Tab、点击外部关闭；
 * 移动端以底部弹层呈现，并 portal 到 body 以避开 sticky header 的 backdrop-filter 包含块。
 */
export default function AccountMenu() {
  const { session, profile, logout, theme, setTheme, isLoggedIn, role, openLogin } = useApp()
  const location = useLocation()
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 680px)').matches)
  const rootRef = useRef(null)
  const menuRef = useRef(null)
  const triggerRef = useRef(null)
  const itemRefs = useRef([])
  const username = session.username || ''
  const isRunner = role === ROLES.RUNNER
  const isAdmin = role === ROLES.ADMIN
  const accountItems = [
    ...(isLoggedIn ? [{
      key: 'profile',
      label: '个人信息',
      icon: IconEdit,
      to: '/profile',
      state: { from: location.pathname + location.search + location.hash },
    }] : []),
    ...(isRunner ? [{ key: 'my-races', label: '个人赛事', icon: IconStar, to: '/#my-races' }] : []),
    ...(isAdmin ? [{ key: 'admin', label: '赛事管理', icon: IconShield, href: '/admin/' }] : []),
    ...(isRunner || isAdmin ? [{ key: 'results', label: '个人成绩管理', icon: IconShield, to: ROUTES.RESULTS }] : []),
    ...(isLoggedIn ? [{ key: 'settings', label: '设置', icon: IconSettings, to: ROUTES.SETTINGS }] : []),
    ...(isLoggedIn
      ? [{ key: 'logout', label: '退出登录', icon: IconLogout, action: logout, danger: true }]
      : [
        { key: 'login', label: '登录', action: openLogin },
        { key: 'register', label: '注册跑者账号', to: '/#register' },
      ]),
  ]
  const items = [
    ...accountItems,
    { key: 'divider', divider: true },
    { key: 'classic', label: '经典主题', checked: theme === 'classic', action: () => setTheme('classic') },
    { key: 'trail', label: '山野日历', checked: theme === 'trail', action: () => setTheme('trail') },
  ].filter((item) => !item.divider || accountItems.length > 0)

  useEffect(() => {
    const query = window.matchMedia('(max-width: 680px)')
    const onChange = (event) => {
      setMobile(event.matches)
      setOpen(false)
    }
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  useEffect(() => {
    if (!open) return undefined
    function handleOutside(event) {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target))
        setOpen(false)
    }
    function handleEscape(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        triggerRef.current?.focus()
      }
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  useEffect(() => {
    if (open) setActiveIndex(0)
  }, [open])

  useEffect(() => {
    if (open) itemRefs.current[activeIndex]?.focus()
  }, [open, activeIndex])

  function closeMenu(focusTrigger = true) {
    setOpen(false)
    if (focusTrigger) triggerRef.current?.focus()
  }

  async function choose(item) {
    closeMenu(item.checked !== undefined)
    if (item.action) {
      try {
        await item.action()
      } catch {
        // 退出或打开资料失败时保持当前页面
      }
    }
  }

  function handleTriggerKeyDown(event) {
    if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) {
      event.preventDefault()
      setActiveIndex(0)
      setOpen(true)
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
      itemRefs.current[activeIndex]?.click()
    } else if (event.key === 'Tab') {
      setOpen(false)
    }
  }

  function renderMenu() {
    return (
      <div ref={menuRef} className="account-menu-panel" role="menu" aria-label="个人菜单" onKeyDown={handleMenuKeyDown}>
        <div className="account-menu-head">
          <span className="account-menu-name">{profile.nickname || username || '访客'}</span>
          <span className="account-menu-username">{username}</span>
        </div>
        {items.map((item, index) => {
          if (item.divider)
            return <div key={item.key} className="account-menu-divider" role="separator" />
          const isThemeItem = item.checked !== undefined
          const Icon = item.icon
          const className = `account-menu-item${index === activeIndex ? ' active' : ''}${item.danger ? ' danger' : ''}${isThemeItem ? ' theme-item' : ''}`
          const content = <>
            {Icon && <Icon size={15} />}
            <span>{item.label}</span>
            {item.checked && <span aria-hidden="true">✓</span>}
          </>
          return item.href ? (
            <a
              key={item.key}
              ref={(node) => { itemRefs.current[index] = node }}
              href={item.href}
              role="menuitem"
              tabIndex={-1}
              className={className}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => closeMenu(false)}
            >
              {content}
            </a>
          ) : item.to ? (
            <Link
              key={item.key}
              ref={(node) => { itemRefs.current[index] = node }}
              to={item.to}
              state={item.state}
              role="menuitem"
              tabIndex={-1}
              className={className}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => closeMenu(false)}
            >
              {content}
            </Link>
          ) : (
            isThemeItem ? (
              <button
                key={item.key}
                type="button"
                role="menuitemradio"
                aria-checked={item.checked}
                tabIndex={-1}
                className={className}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => item.action()}
              >
                {content}
              </button>
            ) : (
              <button
                key={item.key}
                ref={(node) => { itemRefs.current[index] = node }}
                type="button"
                role="menuitem"
                tabIndex={-1}
                className={className}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(item)}
              >
                {content}
              </button>
            )
          )
        })}
      </div>
    )
  }

  return (
    <div ref={rootRef} className={`account-menu${open ? ' open' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="account-avatar-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`个人菜单：${profile.nickname || username || '访客'}`}
        title={`${profile.nickname || username || '访客'} · 个人菜单`}
        onClick={() => (open ? closeMenu(false) : setOpen(true))}
        onKeyDown={handleTriggerKeyDown}
      >
        {profile.avatar
          ? <img className="account-avatar-img" src={avatarSrc(profile.avatar)} alt="" />
          : <span className="account-avatar-default" aria-hidden="true">{avatarInitial(profile, username)}</span>}
      </button>
      {mobile
        ? (open && createPortal(renderMenu(), document.body))
        : (open ? renderMenu() : null)}
    </div>
  )
}
