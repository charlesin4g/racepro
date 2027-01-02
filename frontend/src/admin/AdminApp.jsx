import Password from '../../admin/Password'
import PasswordInput from '../components/PasswordInput'
import { useState, useEffect, useRef, useId } from 'react'
import { Routes, Route, Navigate, Link, useLocation, useNavigate } from 'react-router-dom'
import '../../admin/admin.css'
import { request } from '../api'
import { IconLogo, IconShield, IconEdit, IconDatabase, IconLogout, IconExternal } from '../components/Icons'
import { ROLES } from '../data/roles'
import { avatarInitial, avatarSrc, fetchProfile } from '../data/profile'
import DataMaintenance from '../../admin/DataMaintenance'
import NewRace from '../../admin/NewRace'
import AiImportKey from '../../admin/AiImportKey'
import Accounts from '../../admin/Accounts'
import Reviews from '../../admin/Reviews'

/**
 * Shared admin UI. Used both by the standalone /admin/ bundle
 * (frontend/admin/main.jsx, its own Router, embedded=false) and, lazily,
 * by the main SPA's "/admin/*" route (embedded=true), so there is a single
 * implementation to maintain. Both mounts place this subtree at the literal
 * path "/admin/*", so every absolute link/navigate target below is written
 * as "/admin[...]" rather than relying on a router basename.
 */

const LOGIN_ERROR_ID = 'admin-login-error'
const FIELD_ELEMENT_IDS = {
  username: 'admin-username',
  password: 'admin-password',
  confirm: 'admin-confirm',
}

function Login({ setup, onSuccess, notice, embedded }) {
  const [error, setError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [busy, setBusy] = useState(false)
  const errorRef = useRef(null)

  function focusTarget(field) {
    window.requestAnimationFrame(() => {
      const element = field ? document.getElementById(FIELD_ELEMENT_IDS[field]) : errorRef.current
      element?.focus()
    })
  }

  function fail(message, fields = [], focusField = '') {
    setFieldErrors(Object.fromEntries(fields.map((field) => [field, true])))
    setError(message)
    setBusy(false)
    focusTarget(focusField)
  }

  function clearFieldError(field) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
  }

  async function submit(event) {
    event.preventDefault()
    const { username, password, confirm } = Object.fromEntries(
      new FormData(event.currentTarget),
    )
    if (setup && password !== confirm) {
      fail('两次输入的密码不一致。', ['confirm'], 'confirm')
      return
    }
    setBusy(true)
    setError('')
    setFieldErrors({})
    try {
      onSuccess(
        await request('auth/' + (setup ? 'setup' : 'login'), 'POST', {
          username,
          password,
        }),
      )
    } catch (e) {
      const message = e.message || '操作失败，请重试。'
      if (/账号或密码错误|请检查账号和密码/.test(message)) {
        fail(message, ['username', 'password'], 'password')
      } else if (setup && /密码/.test(message)) {
        fail(message, ['password'], 'password')
      } else {
        fail(message, [], '')
      }
    }
  }

  const fieldDescribedBy = (field) => (fieldErrors[field] ? LOGIN_ERROR_ID : undefined)
  const Shell = embedded ? 'div' : 'main'
  return (
    <Shell className="login">
      <form className="panel" onSubmit={submit}>
        <div className="brand">
          <span className="brand-mark">
            <IconLogo size={22} />
          </span>
          RacePro
        </div>
        <h1>{setup ? '创建管理员' : '管理员登录'}</h1>
        <p>
          {setup
            ? '首次使用，请设置本机唯一的管理员账号。'
            : '登录后可录入和编辑赛事。'}
        </p>
        {notice && <p role="status">{notice}</p>}
        <label>
          管理员账号
          <input
            id="admin-username"
            name="username"
            autoComplete="username"
            maxLength={64}
            required
            autoFocus
            aria-invalid={Boolean(fieldErrors.username)}
            aria-describedby={fieldDescribedBy('username')}
            onChange={() => clearFieldError('username')}
          />
        </label>
        <label htmlFor="admin-password">密码</label>
        <PasswordInput
          label="密码"
          id="admin-password"
          name="password"
          placeholder={setup ? '至少 12 个字符' : ''}
          minLength={setup ? 12 : 1}
          maxLength={256}
          autoComplete={setup ? 'new-password' : 'current-password'}
          required
          aria-invalid={Boolean(fieldErrors.password)}
          aria-describedby={fieldDescribedBy('password')}
          onChange={() => clearFieldError('password')}
        />
        {setup && <>
          <label htmlFor="admin-confirm">确认密码</label>
          <PasswordInput
            label="确认密码"
            id="admin-confirm"
            name="confirm"
            autoComplete="new-password"
            required
            aria-invalid={Boolean(fieldErrors.confirm)}
            aria-describedby={fieldDescribedBy('confirm')}
            onChange={() => clearFieldError('confirm')}
          />
        </>}
        {error && (
          <p id={LOGIN_ERROR_ID} role="alert" tabIndex={-1} ref={errorRef}>
            {error}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? '请稍候…' : setup ? '创建并登录' : '登录'}
        </button>
        {embedded
          ? <Link to="/races" className="back">返回赛事广场</Link>
          : <a href="/races" className="back">返回赛事广场</a>}
      </form>
    </Shell>
  )
}

const ACCOUNT_MENU_ITEMS = 6

function AdminAccountMenu({ username, logout }) {
  const [open, setOpen] = useState(false)
  const [activeIndex, setActiveIndex] = useState(0)
  const [profile, setProfile] = useState(null)
  const rootRef = useRef(null)
  const triggerRef = useRef(null)
  const itemRefs = useRef([])
  const menuId = useId()

  useEffect(() => {
    let cancelled = false
    fetchProfile().then((data) => { if (!cancelled) setProfile(data) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  function focusItem(index) {
    const next = ((index % ACCOUNT_MENU_ITEMS) + ACCOUNT_MENU_ITEMS) % ACCOUNT_MENU_ITEMS
    setActiveIndex(next)
    window.requestAnimationFrame(() => itemRefs.current[next]?.focus())
  }

  function openMenu(startIndex = 0) {
    setActiveIndex(startIndex)
    setOpen(true)
  }

  function closeMenu(returnFocus = true) {
    setOpen(false)
    if (returnFocus) window.requestAnimationFrame(() => triggerRef.current?.focus())
  }

  useEffect(() => {
    if (!open) return undefined
    window.requestAnimationFrame(() => {
      itemRefs.current[activeIndex]?.focus()
    })
    function handleOutside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    return () => document.removeEventListener('mousedown', handleOutside)
  }, [open])

  function handleTriggerKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      openMenu(0)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      openMenu(ACCOUNT_MENU_ITEMS - 1)
    } else if (event.key === 'Escape' && open) {
      event.preventDefault()
      closeMenu(false)
    }
  }

  function handleMenuKeyDown(event) {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      focusItem(activeIndex + 1)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      focusItem(activeIndex - 1)
    } else if (event.key === 'Home') {
      event.preventDefault()
      focusItem(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      focusItem(ACCOUNT_MENU_ITEMS - 1)
    } else if (event.key === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      closeMenu(true)
    } else if (event.key === 'Tab') {
      setOpen(false)
    } else if (event.key === ' ' && event.target?.tagName === 'A') {
      event.preventDefault()
      event.target.click()
    }
  }

  const itemProps = (index) => ({
    ref: (node) => { itemRefs.current[index] = node },
    role: 'menuitem',
    tabIndex: activeIndex === index ? 0 : -1,
    onClick: () => {
      setActiveIndex(index)
      setOpen(false)
    },
  })

  return (
    <div ref={rootRef} className={`account-menu${open ? ' open' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        className="account-avatar-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`个人菜单：${profile?.nickname || username}`}
        title={`${profile?.nickname || username} · 个人菜单`}
        onClick={() => (open ? closeMenu(false) : openMenu(0))}
        onKeyDown={handleTriggerKeyDown}
      >
        {profile?.avatar
          ? <img className="account-avatar-img" src={avatarSrc(profile.avatar)} alt="" />
          : <span className="account-avatar-default" aria-hidden="true">{avatarInitial(profile, username)}</span>}
      </button>
      {open && (
        <div
          id={menuId}
          className="account-menu-panel"
          role="menu"
          aria-label="个人菜单"
          onKeyDown={handleMenuKeyDown}
        >
          <div className="account-menu-head">
            <span className="account-menu-name">{profile?.nickname || username}</span>
            <span className="account-menu-username">{username}</span>
          </div>
          <a className="account-menu-item" href="/races" target="_blank" rel="noopener" {...itemProps(0)}>
            <IconExternal size={15} />
            <span>赛事广场 ↗</span>
          </a>
          <Link className="account-menu-item" to="/admin/password" {...itemProps(1)}>
            <IconEdit size={15} />
            <span>修改密码</span>
          </Link>
          <Link className="account-menu-item" to="/admin/ai-import-key" {...itemProps(2)}>
            <IconDatabase size={15} />
            <span>AI 导入密钥</span>
          </Link>
          <Link className="account-menu-item" to="/admin/accounts" {...itemProps(3)}>
            <IconShield size={15} />
            <span>账号管理</span>
          </Link>
          <Link className="account-menu-item" to="/admin/reviews" {...itemProps(4)}>
            <IconEdit size={15} />
            <span>评价管理</span>
          </Link>
          <button type="button" className="account-menu-item danger" {...itemProps(5)} onClick={() => { setOpen(false); logout() }}>
            <IconLogout size={15} />
            <span>退出登录</span>
          </button>
        </div>
      )}
    </div>
  )
}

function AdminTopNav() {
  const location = useLocation()
  const path = location.pathname.replace(/\/+$/, '')
  let current = '赛事列表'
  if (/\/admin\/races\/new$/.test(path)) {
    current = new URLSearchParams(location.search).has('edit') ? '编辑赛事' : '新增赛事'
  } else if (/\/admin\/ai-import-key$/.test(path)) {
    current = 'AI 导入密钥'
  } else if (/\/admin\/password$/.test(path)) {
    current = '修改密码'
  } else if (/\/admin\/accounts$/.test(path)) {
    current = '账号管理'
  } else if (/\/admin\/reviews$/.test(path)) {
    current = '评价管理'
  }
  const onList = current === '赛事列表'
  return (
    <nav className="admin-topnav" aria-label="管理后台导航">
      {onList ? (
        <span className="admin-nav-current" aria-current="page">赛事列表</span>
      ) : (
        <>
          <Link className="admin-nav-link" to="/admin">← 返回赛事列表</Link>
          <span className="admin-nav-sep" aria-hidden="true">/</span>
          <span className="admin-nav-current" aria-current="page">{current}</span>
        </>
      )}
    </nav>
  )
}

export default function AdminApp({ embedded = false }) {
  const navigate = useNavigate()
  const [notice, notify] = useState('')
  const [session, set] = useState(null)
  const [error, report] = useState('')
  const Shell = embedded ? 'div' : 'main'
  useEffect(() => {
    const refresh = () =>
      request('auth/session')
        .then((s) => {
          set(s)
          report('')
        })
        .catch((e) => {
          set(null)
          report(e.message)
        })
    const clear = () => {
      try {
        sessionStorage.removeItem('race-assistant-race-draft')
      } catch {}
      set({ username: null })
    }
    const check = () => {
      if (!document.hidden) refresh()
    }
    refresh()
    window.addEventListener('unauthorized', clear)
    document.addEventListener('visibilitychange', check)
    return () => {
      window.removeEventListener('unauthorized', clear)
      document.removeEventListener('visibilitychange', check)
    }
  }, [])
  useEffect(() => {
    if (!session?.expires) return
    const id = setTimeout(
      () => window.dispatchEvent(new Event('unauthorized')),
      Math.max(0, session.expires - Date.now()),
    )
    return () => clearTimeout(id)
  }, [session])
  async function logout() {
    try {
      await request('auth/logout', 'POST', {})
      window.dispatchEvent(new Event('unauthorized'))
    } catch (e) {
      report(e.message)
    }
  }
  if (!session)
    return (
      <Shell className="empty-state admin-shell">
        {error || '正在检查登录状态…'}
        {error && (
          <button className="btn" onClick={() => location.reload()}>
            重试
          </button>
        )}
      </Shell>
    )
  if (session.readOnly)
    return (
      <Shell className="empty-state admin-shell">
        <h1>赛事管理暂不可用</h1>
        <p>当前为只读模式，管理员暂时无法登录和修改赛事。</p>
        {embedded ? <Link to="/races">返回赛事广场</Link> : <a href="/races">返回赛事广场</a>}
      </Shell>
    )
  if (session.role === ROLES.RUNNER)
    return (
      <Shell className="empty-state admin-shell">
        <IconShield size={28} />
        <h1>仅管理员可访问赛事管理</h1>
        <p>当前账号为跑者，注册跑者账号不会获得赛事管理权限。请退出后使用管理员账号登录。</p>
        {embedded
          ? <Link to="/races" className="btn primary">返回赛事广场</Link>
          : <a href="/races" className="btn primary">返回赛事广场</a>}
        <button type="button" className="btn" onClick={logout}>退出当前账号</button>
      </Shell>
    )
  if (!session.username)
    return (
      <Login
        setup={session.setup}
        embedded={embedded}
        notice={session.needsReset ? '请先由本机管理员配置登录密码。' : notice}
        onSuccess={(s) => {
          notify('')
          set(s)
        }}
      />
    )

  const adminRoutes = (
    <Routes>
      <Route
        path="password"
        element={
          <Password
            username={session.username}
            onChanged={() => {
              // 通过 Router 导航回到赛事列表，确保重新登录后不会仍停留在旧的 /admin/password 路由。
              navigate('/admin', { replace: true })
              notify('密码已更新，请使用新密码登录。')
              window.dispatchEvent(new Event('unauthorized'))
            }}
          />
        }
      />
      <Route path="ai-import-key" element={<AiImportKey />} />
      <Route path="accounts" element={<Accounts />} />
      <Route path="reviews" element={<Reviews />} />
      <Route index element={<DataMaintenance />} />
      <Route path="races/new" element={<NewRace />} />
      <Route path="*" element={<Navigate to="/admin" replace />} />
    </Routes>
  )
  const ContentTag = embedded ? 'div' : 'main'
  return (
    <>
      <header className={embedded ? 'admin-embedded-header' : undefined}>
        <div className="wrap nav manage">
          <AdminTopNav />
          <div className="nav-account"><AdminAccountMenu username={session.username} logout={logout} /></div>
        </div>
      </header>
      <ContentTag className="wrap main-content admin-shell">
        {error && <p role="alert">{error}</p>}
        {adminRoutes}
      </ContentTag>
    </>
  )
}
