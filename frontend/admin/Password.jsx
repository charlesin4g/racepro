import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../src/api'
import PasswordInput from '../src/components/PasswordInput'

const FIELD_IDS = {
  currentPassword: 'current-password',
  newPassword: 'new-password',
  confirmation: 'confirm-password',
}

export default function Password({ username, onChanged }) {
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const formErrorRef = useRef(null)

  function focusField(field) {
    window.requestAnimationFrame(() => {
      const id = FIELD_IDS[field]
      if (id) document.getElementById(id)?.focus()
      else formErrorRef.current?.focus()
    })
  }

  function failField(field, message) {
    setFieldErrors({ [field]: message })
    setFormError('')
    focusField(field)
  }

  function clearField(field) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
    setFormError('')
  }

  async function submit(event) {
    event.preventDefault()
    const { currentPassword, newPassword, confirmation } = Object.fromEntries(
      new FormData(event.currentTarget),
    )
    if (newPassword.trim().length < 12)
      return failField('newPassword', '新密码至少需要 12 个字符。')
    if (newPassword !== confirmation)
      return failField('confirmation', '两次输入的新密码不一致。')
    if (currentPassword === newPassword)
      return failField('newPassword', '新密码不能与当前密码相同。')
    setBusy(true)
    setFieldErrors({})
    setFormError('')
    try {
      await request('auth/password', 'POST', { currentPassword, newPassword })
      onChanged()
    } catch (e) {
      const message = e.message || '修改密码失败，请重试。'
      let field = ''
      if (/当前密码错误/.test(message)) field = 'currentPassword'
      else if (/新密码|至少需要 12/.test(message)) field = 'newPassword'
      setBusy(false)
      if (field) failField(field, message)
      else {
        setFormError(message)
        focusField('')
      }
    }
  }

  const fieldProps = (field) => {
    const message = fieldErrors[field]
    return {
      'aria-invalid': Boolean(message),
      'aria-describedby': message ? `${FIELD_IDS[field]}-error` : undefined,
      onChange: () => clearField(field),
    }
  }

  return (
    <section className="login password-page">
      <form className="panel" onSubmit={submit}>
        <h1>修改密码</h1>
        <p>修改成功后，所有设备都需要重新登录。</p>
        <input
          type="hidden"
          name="username"
          autoComplete="username"
          value={username}
        />
        <label htmlFor="current-password">当前密码</label>
        <PasswordInput label="当前密码" id="current-password" name="currentPassword" autoComplete="current-password" maxLength={256} required autoFocus {...fieldProps('currentPassword')} />
        {fieldErrors.currentPassword && (
          <p id="current-password-error" className="field-error" role="alert">
            {fieldErrors.currentPassword}
          </p>
        )}
        <label htmlFor="new-password">新密码</label>
        <PasswordInput label="新密码" id="new-password" name="newPassword" autoComplete="new-password" placeholder="至少 12 个字符" maxLength={256} required {...fieldProps('newPassword')} />
        {fieldErrors.newPassword && (
          <p id="new-password-error" className="field-error" role="alert">
            {fieldErrors.newPassword}
          </p>
        )}
        <label htmlFor="confirm-password">确认新密码</label>
        <PasswordInput label="确认新密码" id="confirm-password" name="confirmation" autoComplete="new-password" maxLength={256} required {...fieldProps('confirmation')} />
        {fieldErrors.confirmation && (
          <p id="confirm-password-error" className="field-error" role="alert">
            {fieldErrors.confirmation}
          </p>
        )}
        {formError && (
          <p
            id="password-form-error"
            className="field-error"
            role="alert"
            tabIndex={-1}
            ref={formErrorRef}
          >
            {formError}
          </p>
        )}
        <button className="btn primary" disabled={busy}>
          {busy ? '正在保存…' : '保存新密码'}
        </button>
        <Link className="back" to="/admin">
          取消
        </Link>
      </form>
    </section>
  )
}
