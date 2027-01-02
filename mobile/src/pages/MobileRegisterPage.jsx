import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import { validateRegistration } from '../roles'
import MobilePasswordInput from '../components/MobilePasswordInput'
import { useDocumentTitle } from '../useDocumentTitle'

const FIELD_IDS = {
  username: 'm-register-username',
  password: 'm-register-password',
  confirmPassword: 'm-register-confirm',
  nickname: 'm-register-nickname',
  consent: 'm-register-consent',
}

const FIELD_ORDER = ['username', 'password', 'confirmPassword', 'nickname', 'consent']

export default function MobileRegisterPage() {
  const { register, isLoggedIn, role } = useMobileAuth()
  const navigate = useNavigate()
  const [values, setValues] = useState({ username: '', password: '', confirmPassword: '', nickname: '', consent: false })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState(false)
  const [focusTarget, setFocusTarget] = useState(null)
  const successHeadingRef = useRef(null)
  useDocumentTitle(success ? '注册成功' : '注册')

  useEffect(() => {
    if (!focusTarget) return
    const id = FIELD_IDS[focusTarget.field]
    if (id) document.getElementById(id)?.focus()
  }, [focusTarget])

  useEffect(() => {
    if (success) successHeadingRef.current?.focus()
  }, [success])

  function update(field, value) {
    setValues((prev) => ({ ...prev, [field]: value }))
    setErrors((prev) => (prev[field] ? { ...prev, [field]: undefined } : prev))
    setBanner('')
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const found = validateRegistration(values)
    setErrors(found)
    if (Object.keys(found).length) {
      const first = FIELD_ORDER.find((field) => found[field])
      if (first) setFocusTarget({ field: first, seq: Date.now() })
      return
    }
    setBusy(true)
    setBanner('')
    try {
      await register(values)
      setSuccess(true)
      setValues((prev) => ({ ...prev, password: '', confirmPassword: '' }))
    } catch (err) {
      setBanner(err.message || '注册失败，请稍后重试。')
      setValues((prev) => ({ ...prev, password: '', confirmPassword: '' }))
    } finally {
      setBusy(false)
    }
  }

  if (success) {
    return (
      <section className="mobile-auth-card mobile-empty-state">
        <h1 ref={successHeadingRef} tabIndex={-1} className="mobile-auth-title">注册成功</h1>
        <p className="mobile-auth-success" role="status">注册成功，欢迎加入！已为你登录跑者账号。</p>
        <button type="button" className="mobile-retry-btn" onClick={() => navigate('/')}>
          进入赛事广场
        </button>
      </section>
    )
  }

  if (isLoggedIn) {
    return (
      <section className="mobile-auth-card mobile-empty-state" role="status">
        <h1>已登录，无需注册</h1>
        <p>{role === 'admin' ? '管理员账号无需注册跑者账号。' : '当前登录的是跑者账号。'}</p>
        <button type="button" className="mobile-retry-btn" onClick={() => navigate('/')}>返回赛事广场</button>
      </section>
    )
  }

  return (
    <section className="mobile-auth-card">
      <h1 className="mobile-auth-title">注册跑者账号</h1>
      <p className="mobile-auth-sub">用于加入我的赛事与记录成绩；不会获得赛事管理权限。</p>
      {banner && <p className="mobile-auth-error" role="alert">{banner}</p>}
      <form onSubmit={submit} noValidate>
        <div className="mobile-field">
          <label htmlFor="m-register-username">跑者账号 *</label>
          <input
            id="m-register-username"
            value={values.username}
            onChange={(e) => update('username', e.target.value)}
            maxLength={64}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            inputMode="text"
            placeholder="3–64 位字母、数字、下划线或短横线"
            aria-invalid={Boolean(errors.username)}
            aria-describedby={errors.username ? 'm-register-username-error' : undefined}
            disabled={busy || success}
          />
          {errors.username && <p id="m-register-username-error" className="mobile-field-error" role="alert">{errors.username}</p>}
        </div>
        <div className="mobile-field">
          <label htmlFor="m-register-password">密码 *</label>
          <MobilePasswordInput
            id="m-register-password"
            value={values.password}
            onChange={(e) => update('password', e.target.value)}
            maxLength={256}
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            placeholder="12–256 个字符，不能与账号相同"
            aria-invalid={Boolean(errors.password)}
            aria-describedby={errors.password ? 'm-register-password-error' : undefined}
            disabled={busy || success}
          />
          {errors.password && <p id="m-register-password-error" className="mobile-field-error" role="alert">{errors.password}</p>}
        </div>
        <div className="mobile-field">
          <label htmlFor="m-register-confirm">确认密码 *</label>
          <MobilePasswordInput
            id="m-register-confirm"
            value={values.confirmPassword}
            onChange={(e) => update('confirmPassword', e.target.value)}
            maxLength={256}
            autoComplete="new-password"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            aria-invalid={Boolean(errors.confirmPassword)}
            aria-describedby={errors.confirmPassword ? 'm-register-confirm-error' : undefined}
            disabled={busy || success}
          />
          {errors.confirmPassword && <p id="m-register-confirm-error" className="mobile-field-error" role="alert">{errors.confirmPassword}</p>}
        </div>
        <div className="mobile-field">
          <label htmlFor="m-register-nickname">昵称</label>
          <input
            id="m-register-nickname"
            value={values.nickname}
            onChange={(e) => update('nickname', e.target.value)}
            maxLength={32}
            autoComplete="nickname"
            placeholder="可选，留空默认同账号"
            aria-invalid={Boolean(errors.nickname)}
            aria-describedby={errors.nickname ? 'm-register-nickname-error' : undefined}
            disabled={busy || success}
          />
          {errors.nickname && <p id="m-register-nickname-error" className="mobile-field-error" role="alert">{errors.nickname}</p>}
        </div>
        <div className="mobile-field">
          <label className="mobile-consent">
            <input
              id="m-register-consent"
              type="checkbox"
              checked={values.consent}
              onChange={(e) => update('consent', e.target.checked)}
              aria-invalid={Boolean(errors.consent)}
              aria-describedby={errors.consent ? 'm-register-consent-error' : undefined}
              disabled={busy || success}
            />
            <span>我已阅读并同意服务与隐私说明（个人数据与成绩归属仅用于本账号记录）</span>
          </label>
          {errors.consent && <p id="m-register-consent-error" className="mobile-field-error" role="alert">{errors.consent}</p>}
        </div>
        <button type="submit" className="mobile-auth-submit" disabled={busy || success} aria-busy={busy}>
          {busy ? '注册中…' : '注册并登录'}
        </button>
      </form>
      <p className="mobile-auth-forgot">忘记密码？请联系管理员</p>
      <div className="mobile-auth-foot">
        <button type="button" className="mobile-auth-link" onClick={() => navigate('/login')}>已有账号？返回登录</button>
        <Link to="/" className="mobile-auth-link">先浏览赛事广场</Link>
      </div>
    </section>
  )
}
