import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { IconShield, IconX } from './Icons'
import { useApp } from '../context/AppContext'

export default function LoginDialog() {
  const { loginOpen, closeLogin, login, session } = useApp()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const userRef = useRef(null)

  useEffect(() => {
    if (!loginOpen) return
    setError('')
    setBusy(false)
    const timer = window.setTimeout(() => userRef.current?.focus(), 0)
    const onKeyDown = (event) => {
      if (event.key === 'Escape') closeLogin()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [loginOpen, closeLogin])

  if (!loginOpen) return null

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      await login(username.trim(), password)
      setPassword('')
    } catch (err) {
      setError(err.message || '登录失败，请重试。')
    } finally {
      setBusy(false)
    }
  }

  return createPortal(
    <div
      className="login-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) closeLogin()
      }}
    >
      <div
        className="login-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-title"
      >
        <button
          type="button"
          className="login-close"
          onClick={closeLogin}
          aria-label="关闭登录窗口"
        >
          <IconX size={16} />
        </button>
        <div className="login-head">
          <span className="login-icon"><IconShield size={20} /></span>
          <h2 id="login-title">登录后查看我的赛事</h2>
          <p>使用本站管理员账号登录，解锁「我的赛事」标签页。</p>
        </div>

        <form onSubmit={submit}>
          <div className="field-block">
            <label htmlFor="login-username">账号</label>
            <input
              id="login-username"
              ref={userRef}
              autoComplete="username"
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              maxLength={64}
              required
              disabled={busy}
            />
          </div>
          <div className="field-block">
            <label htmlFor="login-password">密码</label>
            <input
              id="login-password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              maxLength={256}
              required
              disabled={busy}
            />
          </div>
          {error && <p className="field-error" role="alert">{error}</p>}
          {session.needsReset && (
            <p className="login-note">当前账号需要重置密码，请联系本机管理员。</p>
          )}
          <button type="submit" className="btn primary login-submit" disabled={busy}>
            {busy ? '登录中…' : '登录'}
          </button>
        </form>
      </div>
    </div>,
    document.body,
  )
}
