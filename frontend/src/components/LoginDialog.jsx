import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useNavigate } from 'react-router-dom'
import { IconShield, IconX } from './Icons'
import { useApp } from '../context/AppContext'
import { takeLoginReturn } from '../data/loginReturn'
import { ROUTES } from '../data/roles'
import PasswordInput from './PasswordInput'

export default function LoginDialog() {
  const { loginOpen, closeLogin, login, session } = useApp()
  const navigate = useNavigate()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const userRef = useRef(null)
  const dialogRef = useRef(null)
  const closeLoginRef = useRef(closeLogin)
  const busyRef = useRef(busy)
  closeLoginRef.current = closeLogin
  busyRef.current = busy

  useEffect(() => {
    if (!loginOpen) return
    setError('')
    setBusy(false)
    const previousFocus = document.activeElement
    const timer = window.setTimeout(() => userRef.current?.focus(), 0)
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        if (!busyRef.current) closeLoginRef.current()
        return
      }
      if (event.key !== 'Tab') return
      const controls = [...(dialogRef.current?.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])') || [])].filter((el) => el.getClientRects().length)
      if (!controls.length) { event.preventDefault(); dialogRef.current?.focus(); return }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && (document.activeElement === last || !dialogRef.current.contains(document.activeElement))) { event.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('keydown', onKeyDown)
      if (previousFocus?.isConnected) previousFocus.focus()
    }
  }, [loginOpen])

  if (!loginOpen) return null

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setError('')
    setBusy(true)
    try {
      const data = await login(username.trim(), password)
      setPassword('')
      navigate(takeLoginReturn(), { replace: true })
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
        if (event.target === event.currentTarget && !busy) closeLogin()
      }}
    >
      <div
        className="login-dialog"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-title"
      >
        <button
          type="button"
          className="login-close"
          onClick={() => { if (!busy) closeLogin() }}
          disabled={busy}
          aria-label="关闭登录窗口"
        >
          <IconX size={16} />
        </button>
        <div className="login-head">
          <span className="login-icon"><IconShield size={20} /></span>
          <h2 id="login-title">登录 RacePro</h2>
          <p>登录后可把赛事加入「我的赛事」并记录成绩；管理员账号可进入赛事管理。</p>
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
            <PasswordInput
              id="login-password"
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              maxLength={256}
              required
              disabled={busy}
            />
          </div>
          {error && <p className="field-error" role="alert">{error}</p>}
          <p className="login-forgot">忘记密码？请联系管理员</p>
          {session.needsReset && (
            <p className="login-note">当前账号需要重置密码，请联系本机管理员。</p>
          )}
          <button type="submit" className="btn primary login-submit" disabled={busy}>
            {busy ? '登录中…' : '登录'}
          </button>
          <div className="login-foot">
            <Link to={ROUTES.REGISTER} onClick={closeLogin}>注册跑者账号</Link>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  )
}
