import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconShield, IconX } from '../components/Icons'
import { useApp } from '../context/AppContext'
import { ROLES, ROUTES, validateRegistration } from '../data/roles'
import PasswordInput from '../components/PasswordInput'

export default function RegisterPage() {
  const { register, role, openLogin, clearRegisterTransition } = useApp()
  const navigate = useNavigate()
  const [values, setValues] = useState({ username: '', password: '', confirmPassword: '', nickname: '', consent: false })
  const [errors, setErrors] = useState({})
  const [banner, setBanner] = useState('')
  const [busy, setBusy] = useState(false)
  const [success, setSuccess] = useState(false)
  const userRef = useRef(null)
  const dialogRef = useRef(null)
  const successRef = useRef(null)
  const previousFocusRef = useRef(null)
  const restoreFocusRef = useRef(true)
  const timerRef = useRef(null)
  const busyRef = useRef(busy)
  const successStateRef = useRef(success)
  const closeRegisterRef = useRef(null)
  busyRef.current = busy
  successStateRef.current = success

  function closeRegister() {
    if (busyRef.current) return
    restoreFocusRef.current = true
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    navigate('/')
  }
  closeRegisterRef.current = closeRegister

  function backToLogin() {
    if (busyRef.current || successStateRef.current) return
    restoreFocusRef.current = false
    if (timerRef.current) {
      window.clearTimeout(timerRef.current)
      timerRef.current = null
    }
    navigate('/', { replace: true })
    openLogin()
  }

  // 记录触发元素的焦点；卸载时关闭定时器并按需归还焦点。
  useEffect(() => {
    previousFocusRef.current = document.activeElement
    const focusTimer = window.setTimeout(() => {
      if (userRef.current && document.activeElement !== userRef.current) userRef.current.focus()
    }, 0)
    return () => {
      window.clearTimeout(focusTimer)
      if (timerRef.current) {
        window.clearTimeout(timerRef.current)
        timerRef.current = null
      }
      if (restoreFocusRef.current) {
        const previous = previousFocusRef.current
        const target = previous && previous !== document.body && previous.isConnected
          ? previous
          : document.querySelector('.nav-register-btn')
        if (target && target.isConnected && !target.disabled && typeof target.focus === 'function') target.focus()
      }
    }
  }, [])

  // 注册成功后的过渡由 AppContext 标记保留；离开注册页时清理。
  useEffect(() => () => { clearRegisterTransition() }, [clearRegisterTransition])

  useEffect(() => {
    if (!success) return
    successRef.current?.focus()
  }, [success])

  // 模态焦点约束、Esc 关闭、背景 inert 与滚动锁。
  useEffect(() => {
    const overlay = dialogRef.current
    if (!overlay) return undefined
    const touched = []
    let node = overlay
    while (node && node !== document.body) {
      const parent = node.parentElement
      if (!parent) break
      for (const sibling of Array.from(parent.children)) {
        if (sibling === node) continue
        if (['SCRIPT', 'STYLE', 'LINK', 'TEMPLATE'].includes(sibling.tagName)) continue
        touched.push({
          element: sibling,
          inert: sibling.hasAttribute('inert'),
          ariaHidden: sibling.getAttribute('aria-hidden'),
        })
        sibling.setAttribute('inert', '')
        sibling.setAttribute('aria-hidden', 'true')
      }
      node = parent
    }
    const bodyOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const root = document.documentElement
    const rootOverflow = root ? root.style.overflow : ''
    if (root) root.style.overflow = 'hidden'

    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        closeRegisterRef.current?.()
        return
      }
      if (event.key !== 'Tab') return
      const dialog = dialogRef.current
      if (!dialog) return
      const controls = [...dialog.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')]
        .filter((element) => element.getAttribute('aria-hidden') !== 'true')
      if (!controls.length) {
        event.preventDefault()
        dialog.focus()
        return
      }
      const first = controls[0]
      const last = controls[controls.length - 1]
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
        event.preventDefault()
        first.focus()
      }
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      for (const entry of touched) {
        if (entry.inert) entry.element.setAttribute('inert', '')
        else entry.element.removeAttribute('inert')
        if (entry.ariaHidden === null) entry.element.removeAttribute('aria-hidden')
        else entry.element.setAttribute('aria-hidden', entry.ariaHidden)
      }
      document.body.style.overflow = bodyOverflow
      if (root) root.style.overflow = rootOverflow
    }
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
      if (timerRef.current) window.clearTimeout(timerRef.current)
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        restoreFocusRef.current = false
        navigate('/profile')
      }, 900)
    } catch (err) {
      // 后端仅在账号不可用（重名/受限）时对注册返回 409，直接定位到账号字段。
      if (err?.status === 409) {
        setErrors((previous) => ({ ...previous, username: err.message || '账号不可用或注册受限，请更换账号或稍后重试。' }))
        userRef.current?.focus()
      } else setBanner(err.message || '注册失败，请稍后重试。')
      setValues((prev) => ({ ...prev, password: '', confirmPassword: '' }))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      className="login-overlay register-overlay"
      ref={dialogRef}
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-title"
    >
      <div className="login-dialog register-dialog">
        <button
          type="button"
          className="login-close"
          onClick={() => closeRegisterRef.current?.()}
          aria-label="关闭注册窗口"
          disabled={busy}
        >
          <IconX size={16} />
        </button>
        <div className="login-head">
          <span className="login-icon"><IconShield size={20} /></span>
          <h2 id="register-title">注册跑者账号</h2>
          <p>用于加入我的赛事与记录成绩；不会获得赛事管理权限。</p>
        </div>

        {success && (
          <p ref={successRef} tabIndex={-1} className="success-banner register-success" role="status" aria-live="polite">
            <b>注册成功，欢迎加入！</b>即将前往个人中心完善个人信息…
          </p>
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
          <button type="button" className="btn-link" onClick={backToLogin} disabled={busy || success}>已有账号？返回登录</button>
          <Link to={ROUTES.HOME} className="btn-link">先浏览赛事总览</Link>
        </div>
      </div>
    </div>
  )
}
