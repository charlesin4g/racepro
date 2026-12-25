import Password from './Password'
import PasswordInput from '../src/components/PasswordInput'
import { useState, useEffect, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route, Navigate, Link } from 'react-router-dom'
import '../src/styles.css'
import '../src/glass.css'
import './admin.css'
import '../src/theme.css'
import { request } from '../src/api'
import { IconLogo, IconShield, IconEdit, IconDatabase, IconLogout, IconExternal } from '../src/components/Icons'
import { ROLES, ROUTES } from '../src/data/roles'
import { avatarInitial, avatarSrc, fetchProfile } from '../src/data/profile'
import DataMaintenance from './DataMaintenance'
import NewRace from './NewRace'
import AiImportKey from './AiImportKey'

// The public account menu can change the palette while this tab is open.
window.addEventListener('storage', (event) => {
  if (event.key === 'racepro-theme' || event.key === null)
    document.documentElement.dataset.theme = event.newValue === 'trail' ? 'trail' : 'classic'
})

function Login({ setup, onSuccess, notice }) {
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const { username, password, confirm } = Object.fromEntries(
      new FormData(event.currentTarget),
    )
    if (setup && password !== confirm) return setError('两次输入的密码不一致。')
    setBusy(true)
    setError('')
    try {
      onSuccess(
        await request('auth/' + (setup ? 'setup' : 'login'), 'POST', {
          username,
          password,
        }),
      )
    } catch (e) {
      setError(e.message)
      setBusy(false)
    }
  }
  return (
    <main className="login">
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
            : '登录后可录入、编辑和上下架赛事。'}
        </p>
        {notice && <p role="status">{notice}</p>}
        <label>
          管理员账号
          <input
            name="username"
            autoComplete="username"
            maxLength={64}
            required
            autoFocus
          />
        </label>
        <label htmlFor="admin-password">密码</label>
        <PasswordInput
          id="admin-password"
          name="password"
          placeholder={setup ? '至少 12 个字符' : ''}
          minLength={setup ? 12 : 1}
          maxLength={256}
          autoComplete={setup ? 'new-password' : 'current-password'}
          required
        />
        {setup && <>
          <label htmlFor="admin-confirm">确认密码</label>
          <PasswordInput label="确认密码" id="admin-confirm" name="confirm" autoComplete="new-password" required />
        </>}
        {error && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? '请稍候…' : setup ? '创建并登录' : '登录'}
        </button>
        <a href="/races" className="back">
          返回赛事广场
        </a>
      </form>
    </main>
  )
}
function AdminAccountMenu({ username, logout }) {
  const [open, setOpen] = useState(false)
  const [profile, setProfile] = useState(null)
  const rootRef = useRef(null)
  const menuRef = useRef(null)

  useEffect(() => {
    let cancelled = false
    fetchProfile().then((data) => { if (!cancelled) setProfile(data) }).catch(() => {})
    return () => { cancelled = true }
  }, [])

  useEffect(() => {
    if (!open) return undefined
    function handleOutside(event) {
      if (!rootRef.current?.contains(event.target) && !menuRef.current?.contains(event.target))
        setOpen(false)
    }
    function handleEscape(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  return (
    <div ref={rootRef} className={`account-menu${open ? ' open' : ''}`}>
      <button
        type="button"
        className="account-avatar-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`个人菜单：${profile?.nickname || username}`}
        title={`${profile?.nickname || username} · 个人菜单`}
        onClick={() => setOpen((value) => !value)}
      >
        {profile?.avatar
          ? <img className="account-avatar-img" src={avatarSrc(profile.avatar)} alt="" />
          : <span className="account-avatar-default" aria-hidden="true">{avatarInitial(profile, username)}</span>}
      </button>
      {open && (
        <div ref={menuRef} className="account-menu-panel" role="menu" aria-label="个人菜单">
          <div className="account-menu-head">
            <span className="account-menu-name">{profile?.nickname || username}</span>
            <span className="account-menu-username">{username}</span>
          </div>
          <a className="account-menu-item" href="/races" target="_blank" rel="noopener" role="menuitem" onClick={() => setOpen(false)}>
            <IconExternal size={15} />
            <span>赛事广场 ↗</span>
          </a>
          <Link className="account-menu-item" to="/password" role="menuitem" onClick={() => setOpen(false)}>
            <IconEdit size={15} />
            <span>修改密码</span>
          </Link>
          <Link className="account-menu-item" to="/ai-import-key" role="menuitem" onClick={() => setOpen(false)}>
            <IconDatabase size={15} />
            <span>AI 导入密钥</span>
          </Link>
          <button type="button" className="account-menu-item danger" role="menuitem" onClick={() => { setOpen(false); logout() }}>
            <IconLogout size={15} />
            <span>退出登录</span>
          </button>
        </div>
      )}
    </div>
  )
}
function Admin() {
  const [notice, notify] = useState('')
  const [session, set] = useState(null)
  const [error, report] = useState('')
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
      <main className="empty-state">
        {error || '正在检查登录状态…'}
        {error && (
          <button className="btn" onClick={() => location.reload()}>
            重试
          </button>
        )}
      </main>
    )
  if (session.readOnly)
    return (
      <main className="empty-state">
        <h1>赛事管理暂不可用</h1>
        <p>当前为只读模式，管理员登录和写入已关闭。</p>
        <a href="/races">返回赛事广场</a>
      </main>
    )
  if (session.role === ROLES.RUNNER)
    return (
      <main className="empty-state">
        <IconShield size={28} />
        <h1>403 · 仅管理员角色可访问赛事管理</h1>
        <p>当前账号为跑者，注册跑者账号不会获得赛事管理权限。</p>
        <a href="/races" className="btn primary">返回赛事广场</a>
      </main>
    )
  if (!session.username)
    return (
      <Login
        setup={session.setup}
        notice={session.needsReset ? '请先由本机管理员配置登录密码。' : notice}
        onSuccess={(s) => {
          notify('')
          set(s)
        }}
      />
    )
  return (
    <BrowserRouter basename="/admin">
      <header>
        <div className="wrap nav manage">
          <Link className="brand" to="/">
            <span className="brand-mark">
              <IconShield />
            </span>
            赛事管理
          </Link>
          <div className="nav-spacer" />
          <div className="nav-account"><AdminAccountMenu username={session.username} logout={logout} /></div>
        </div>
      </header>
      <main className="wrap main-content">
        {error && <p role="alert">{error}</p>}
        <Routes>
          <Route
            path="password"
            element={
              <Password
                username={session.username}
                onChanged={() => {
                  history.replaceState(null, '', '/admin/')
                  notify('密码已更新，请使用新密码登录。')
                  window.dispatchEvent(new Event('unauthorized'))
                }}
              />
            }
          />
          <Route path="ai-import-key" element={<AiImportKey />} />
          <Route index element={<DataMaintenance />} />
          <Route path="races/new" element={<NewRace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </BrowserRouter>
  )
}
createRoot(document.getElementById('root')).render(<Admin />)
