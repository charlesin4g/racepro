import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import { validateRegistration } from '../roles'

export default function MobileRegisterPage() {
  const { register, isLoggedIn, role } = useMobileAuth()
  const navigate = useNavigate()
  const [values, setValues] = useState({ username: '', password: '', confirmPassword: '', nickname: '', consent: false })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState(false)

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
    if (Object.keys(found).length) return
    setBusy(true)
    setBanner('')
    try {
      await register(values)
      setSuccess(true)
      setValues((prev) => ({ ...prev, password: '', confirmPassword: '' }))
      window.setTimeout(() => navigate('/'), 900)
    } catch (err) {
      setBanner(err.message || '注册失败，请稍后重试。')
      setValues((prev) => ({ ...prev, password: '', confirmPassword: '' }))
    } finally {
      setBusy(false)
    }
  }

  if (isLoggedIn) {
    return (
      <section className="mobile-auth-card mobile-empty-state" role="status">
        <h1>已登录，无需注册</h1>
        <p>{role === 'admin' ? '当前为管理员账号，注册仅面向跑者。' : '当前已登录跑者账号。'}</p>
        <button type="button" className="mobile-retry-btn" onClick={() => navigate('/')}>返回赛事广场</button>
      </section>
    )
  }

  return (
    <section className="mobile-auth-card">
      <h1 className="mobile-auth-title">注册跑者账号</h1>
      <p className="mobile-auth-sub">用于记录个人赛事、成绩与训练；不会获得赛事管理权限。</p>
      {success && <p className="mobile-auth-success" role="status">注册成功，欢迎加入</p>}
      {banner && <p className="mobile-auth-error" role="alert">{banner}</p>}
      <form onSubmit={submit} noValidate>
        <div className="mobile-field">
          <label htmlFor="m-register-username">跑者账号 *</label>
          <input id="m-register-username" value={values.username} onChange={(e) => update('username', e.target.value)}
            maxLength={64} autoComplete="username" placeholder="3–64 位字母、数字、下划线或短横线"
            aria-invalid={Boolean(errors.username)} disabled={busy || success} />
          {errors.username && <p className="mobile-field-error" role="alert">{errors.username}</p>}
        </div>
        <div className="mobile-field">
          <label htmlFor="m-register-password">密码 *</label>
          <input id="m-register-password" type="password" value={values.password} onChange={(e) => update('password', e.target.value)}
            maxLength={256} autoComplete="new-password" placeholder="12–256 个字符"
            aria-invalid={Boolean(errors.password)} disabled={busy || success} />
          {errors.password && <p className="mobile-field-error" role="alert">{errors.password}</p>}
        </div>
        <div className="mobile-field">
          <label htmlFor="m-register-confirm">确认密码 *</label>
          <input id="m-register-confirm" type="password" value={values.confirmPassword} onChange={(e) => update('confirmPassword', e.target.value)}
            maxLength={256} autoComplete="new-password"
            aria-invalid={Boolean(errors.confirmPassword)} disabled={busy || success} />
          {errors.confirmPassword && <p className="mobile-field-error" role="alert">{errors.confirmPassword}</p>}
        </div>
        <div className="mobile-field">
          <label htmlFor="m-register-nickname">昵称</label>
          <input id="m-register-nickname" value={values.nickname} onChange={(e) => update('nickname', e.target.value)}
            maxLength={32} placeholder="可选，留空默认同账号"
            aria-invalid={Boolean(errors.nickname)} disabled={busy || success} />
          {errors.nickname && <p className="mobile-field-error" role="alert">{errors.nickname}</p>}
        </div>
        <div className="mobile-field">
          <label className="mobile-consent">
            <input type="checkbox" checked={values.consent} onChange={(e) => update('consent', e.target.checked)}
              disabled={busy || success} />
            <span>我已阅读并同意服务与隐私说明</span>
          </label>
          {errors.consent && <p className="mobile-field-error" role="alert">{errors.consent}</p>}
        </div>
        <button type="submit" className="mobile-auth-submit" disabled={busy || success}>
          {busy ? '注册中…' : '注册并登录'}
        </button>
      </form>
      <div className="mobile-auth-foot">
        <button type="button" className="mobile-auth-link" onClick={() => navigate('/login')}>已有账号？返回登录</button>
        <Link to="/" className="mobile-auth-link">先浏览赛事广场</Link>
      </div>
    </section>
  )
}
