import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconShield, IconX } from '../components/Icons'
import { useApp } from '../context/AppContext'
import { ROLES, ROUTES, validateRegistration } from '../data/roles'
import PasswordInput from '../components/PasswordInput'

export default function RegisterPage() {
  const { register, role, openLogin } = useApp()
  const navigate = useNavigate()
  const [values, setValues] = useState({ username: '', password: '', confirmPassword: '', nickname: '', consent: false })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState(false)
  const userRef = useRef(null)

  useEffect(() => {
    const timer = window.setTimeout(() => userRef.current?.focus(), 0)
    return () => window.clearTimeout(timer)
  }, [])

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
      const ids = { username: 'register-username', password: 'register-password', confirmPassword: 'register-confirm', nickname: 'register-nickname', consent: 'register-consent' }
      document.getElementById(ids[Object.keys(found)[0]])?.focus()
      return
    }
    setBusy(true)
    setBanner('')
    try {
      await register({
        username: values.username.trim(),
        password: values.password,
        nickname: values.nickname.trim() || undefined,
        consent: true,
      })
      setSuccess(true)
      setValues((prev) => ({ ...prev, password: '', confirmPassword: '' }))
      window.setTimeout(() => navigate('/profile'), 900)
    } catch (err) {
      if (/账号.*(存在|占用)|用户名.*(存在|占用)/.test(err.message || '')) {
        setErrors((previous) => ({ ...previous, username: err.message }))
        userRef.current?.focus()
      } else setBanner(err.message || '注册失败，请稍后重试。')
      setValues((prev) => ({ ...prev, password: '', confirmPassword: '' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-overlay register-overlay" role="dialog" aria-modal="true" aria-labelledby="register-title">
      <div className="login-dialog register-dialog">
        <button type="button" className="login-close" onClick={() => navigate('/')} aria-label="关闭注册窗口">
          <IconX size={16} />
        </button>
        <div className="login-head">
          <span className="login-icon"><IconShield size={20} /></span>
          <h2 id="register-title">注册跑者账号</h2>
          <p>用于记录个人赛事、成绩与训练；不会获得赛事管理权限。</p>
        </div>

        {success && (
          <p className="success-banner" role="status"><b>注册成功，欢迎加入</b>即将前往赛事广场…</p>
        )}
        {banner && (
          <p className="success-banner error" role="alert"><b>注册未完成</b>{banner}</p>
        )}

        <form onSubmit={submit} noValidate>
          <div className="field-block">
            <label htmlFor="register-username">跑者账号 <span className="required">*</span></label>
            <input
              id="register-username"
              ref={userRef}
              autoComplete="username"
              value={values.username}
              onChange={(event) => update('username', event.target.value)}
              maxLength={64}
              placeholder="3–64 位字母、数字、下划线或短横线"
              aria-invalid={Boolean(errors.username)}
              aria-describedby={errors.username ? "register-username-error" : undefined}
              disabled={busy || success}
              required
            />
            {errors.username && <p id="register-username-error" className="field-error" role="alert">{errors.username}</p>}
          </div>
          <div className="field-block">
            <label htmlFor="register-password">密码 <span className="required">*</span></label>
            <PasswordInput
              id="register-password"
              label="密码"
              autoComplete="new-password"
              value={values.password}
              onChange={(event) => update('password', event.target.value)}
              maxLength={256}
              placeholder="12–256 个字符，不能与账号相同"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={errors.password ? "register-password-error" : undefined}
              disabled={busy || success}
              required
            />
            {errors.password && <p id="register-password-error" className="field-error" role="alert">{errors.password}</p>}
          </div>
          <div className="field-block">
            <label htmlFor="register-confirm">确认密码 <span className="required">*</span></label>
            <PasswordInput
              label="确认密码"
              id="register-confirm"
              autoComplete="new-password"
              value={values.confirmPassword}
              onChange={(event) => update('confirmPassword', event.target.value)}
              maxLength={256}
              aria-invalid={Boolean(errors.confirmPassword)}
              aria-describedby={errors.confirmPassword ? "register-confirm-error" : undefined}
              disabled={busy || success}
              required
            />
            {errors.confirmPassword && <p id="register-confirm-error" className="field-error" role="alert">{errors.confirmPassword}</p>}
          </div>
          <div className="field-block">
            <label htmlFor="register-nickname">昵称</label>
            <input
              id="register-nickname"
              value={values.nickname}
              onChange={(event) => update('nickname', event.target.value)}
              maxLength={32}
              placeholder="可选，留空默认同账号"
              aria-invalid={Boolean(errors.nickname)}
              aria-describedby={errors.nickname ? "register-nickname-error" : undefined}
              disabled={busy || success}
            />
            {errors.nickname && <p id="register-nickname-error" className="field-error" role="alert">{errors.nickname}</p>}
          </div>
          <div className="field-block register-consent">
            <label className="register-consent-label">
              <input
                id="register-consent"
                type="checkbox"
                aria-invalid={Boolean(errors.consent)}
                aria-describedby={errors.consent ? 'register-consent-error' : undefined}
                checked={values.consent}
                onChange={(event) => update('consent', event.target.checked)}
                disabled={busy || success}
              />
              <span>我已阅读并同意服务与隐私说明（个人数据与成绩归属仅用于本账号记录）</span>
            </label>
            {errors.consent && <p id="register-consent-error" className="field-error" role="alert">{errors.consent}</p>}
          </div>

          <button type="submit" className="btn primary login-submit" disabled={busy || success || role === ROLES.ADMIN}>
            {busy ? '注册中…' : '注册并登录'}
          </button>
        </form>

        <div className="register-foot">
          <button type="button" className="btn-link" onClick={openLogin}>已有账号？返回登录</button>
          <Link to={ROUTES.HOME} className="btn-link">先浏览赛事总览</Link>
        </div>
      </div>
    </div>
  )
}
