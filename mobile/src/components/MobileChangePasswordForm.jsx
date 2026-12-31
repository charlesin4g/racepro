import { useRef, useState } from 'react'
import { useMobileAuth } from '../auth'
import { PASSWORD_MIN, validatePasswordChange } from '../roles'
import MobilePasswordInput from './MobilePasswordInput'

const FIELD_ORDER = ['currentPassword', 'newPassword', 'confirmPassword']

// 修改密码表单：/settings 内嵌与 /change-password 强制改密页共用。
// 校验走 shared/roles.js 的 validatePasswordChange；提交由 auth.changePassword 完成
// （POST auth/password 后自动用新密码重新登录，失败退回未登录态）。
export default function MobileChangePasswordForm({
  idPrefix = 'mobile-password',
  submitLabel = '保存新密码',
  busyLabel = '正在保存…',
  onSuccess,
}) {
  const { changePassword } = useMobileAuth()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [errors, setErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const formErrorRef = useRef(null)

  const ids = {
    currentPassword: `${idPrefix}-current`,
    newPassword: `${idPrefix}-new`,
    confirmPassword: `${idPrefix}-confirm`,
  }

  function update(field, value) {
    if (field === 'currentPassword') setCurrentPassword(value)
    else if (field === 'newPassword') setNewPassword(value)
    else setConfirmPassword(value)
    setErrors((prev) => {
      if (!Object.hasOwn(prev, field)) return prev
      const next = { ...prev }
      delete next[field]
      return next
    })
    setFormError('')
  }

  function focusField(field) {
    window.requestAnimationFrame(() => {
      const target = field ? document.getElementById(ids[field]) : formErrorRef.current
      target?.focus()
    })
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const found = validatePasswordChange({ currentPassword, newPassword, confirmPassword })
    const firstField = FIELD_ORDER.find((field) => found[field])
    if (firstField) {
      setErrors(found)
      setFormError('')
      focusField(firstField)
      return
    }
    setBusy(true)
    setErrors({})
    setFormError('')
    try {
      const result = await changePassword(currentPassword, newPassword)
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setBusy(false)
      onSuccess?.(result)
    } catch (error) {
      setBusy(false)
      const message = error?.message || '修改密码失败，请稍后重试。'
      let field = ''
      if (/当前密码/.test(message)) field = 'currentPassword'
      else if (/新密码|至少需要 12|密码需为/.test(message)) field = 'newPassword'
      if (field) {
        setErrors({ [field]: message })
      } else {
        setFormError(message)
        focusField('')
      }
    }
  }

  function inputProps(field) {
    const value = field === 'currentPassword' ? currentPassword : field === 'newPassword' ? newPassword : confirmPassword
    return {
      id: ids[field],
      value,
      onChange: (event) => update(field, event.target.value),
      maxLength: 256,
      autoComplete: field === 'currentPassword' ? 'current-password' : 'new-password',
      autoCapitalize: 'none',
      autoCorrect: 'off',
      spellCheck: false,
      required: true,
      disabled: busy,
      'aria-invalid': Boolean(errors[field]),
      'aria-describedby': errors[field] ? `${ids[field]}-error` : undefined,
    }
  }

  return (
    <form className="mobile-password-form" onSubmit={submit} noValidate>
      <div className="mobile-field">
        <label htmlFor={ids.currentPassword}>当前密码</label>
        <MobilePasswordInput {...inputProps('currentPassword')} />
        {errors.currentPassword && (
          <p id={`${ids.currentPassword}-error`} className="mobile-field-error" role="alert">
            {errors.currentPassword}
          </p>
        )}
      </div>
      <div className="mobile-field">
        <label htmlFor={ids.newPassword}>新密码</label>
        <MobilePasswordInput {...inputProps('newPassword')} placeholder={`至少 ${PASSWORD_MIN} 个字符`} />
        {errors.newPassword && (
          <p id={`${ids.newPassword}-error`} className="mobile-field-error" role="alert">
            {errors.newPassword}
          </p>
        )}
      </div>
      <div className="mobile-field">
        <label htmlFor={ids.confirmPassword}>确认新密码</label>
        <MobilePasswordInput {...inputProps('confirmPassword')} />
        {errors.confirmPassword && (
          <p id={`${ids.confirmPassword}-error`} className="mobile-field-error" role="alert">
            {errors.confirmPassword}
          </p>
        )}
      </div>
      {formError && (
        <p ref={formErrorRef} tabIndex={-1} className="mobile-auth-error" role="alert">
          {formError}
        </p>
      )}
      <p className="mobile-profile-hint">
        修改成功后所有设备上的登录会话都会失效，需要使用新密码重新登录。
      </p>
      <button type="submit" className="mobile-auth-submit" disabled={busy} aria-busy={busy}>
        {busy ? busyLabel : submitLabel}
      </button>
    </form>
  )
}
