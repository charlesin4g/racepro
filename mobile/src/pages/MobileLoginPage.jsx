import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import MobilePasswordInput from '../components/MobilePasswordInput'
import { useDocumentTitle } from '../useDocumentTitle'

export default function MobileLoginPage() {
  const { login, isLoggedIn, role, session } = useMobileAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const notice = typeof location.state?.notice === 'string' ? location.state.notice : ''
  useDocumentTitle('登录')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [errorSeq, setErrorSeq] = useState(0)
  const [busy, setBusy] = useState(false)
  const usernameRef = useRef(null)

  useEffect(() => {
    if (errorSeq > 0) usernameRef.current?.focus()
  }, [errorSeq])

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const data = await login(username.trim(), password)
      setPassword('')
      navigate(data?.mustChangePassword ? '/change-password' : '/', { replace: true })
    } catch (err) {
      if (err?.code === 'must_change_password') {
        setPassword('')
        navigate('/change-password', { replace: true })
        return
      }
      setError(err.message || '登录失败，请重试。')
      setErrorSeq((value) => value + 1)
    } finally {
      setBusy(false)
    }
  }

  if (isLoggedIn) {
    const forced = session.mustChangePassword === true
    return (
      <section className="mobile-auth-card mobile-empty-state" role="status">
        <h1>已登录</h1>
        <p>
          {forced
            ? '当前账号需要先修改初始密码。'
            : role === 'admin' ? '当前登录的是管理员账号。' : '当前登录的是跑者账号。'}
        </p>
        <button
          type="button"
          className="mobile-retry-btn"
          onClick={() => navigate(forced ? '/change-password' : '/')}
        >
          {forced ? '前往修改初始密码' : '返回赛事广场'}
        </button>
      </section>
    )
  }

  return (
    <section className="mobile-auth-card">
      <h1 className="mobile-auth-title">登录 RacePro</h1>
      <p className="mobile-auth-sub">登录后可把赛事加入「我的赛事」并跨设备同步；管理员账号同样可使用个人功能。</p>
      {notice && <p className="mobile-auth-success" role="status">{notice}</p>}
      <form onSubmit={submit}>
        <div className="mobile-field">
          <label htmlFor="m-login-username">账号</label>
          <input
            id="m-login-username"
            ref={usernameRef}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={64}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'm-login-error' : undefined}
          />
        </div>
        <div className="mobile-field">
          <label htmlFor="m-login-password">密码</label>
          <MobilePasswordInput
            id="m-login-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            maxLength={256}
            autoComplete="current-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'm-login-error' : undefined}
          />
        </div>
        {error && <p id="m-login-error" className="mobile-auth-error" role="alert">{error}</p>}
        <p className="mobile-auth-forgot">忘记密码？请联系管理员</p>
        <button type="submit" className="mobile-auth-submit" disabled={busy} aria-busy={busy}>
          {busy ? '登录中…' : '登录'}
        </button>
      </form>
      <div className="mobile-auth-foot">
        <Link to="/register" className="mobile-auth-link">注册跑者账号</Link>
        <Link to="/" className="mobile-auth-link">先浏览赛事广场</Link>
      </div>
    </section>
  )
}
