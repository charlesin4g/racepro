import { useRef, useState } from 'react'
import { changePassword, validatePasswordChange } from '../data/account'
import { PASSWORD_MIN } from '../data/roles'
import PasswordInput from './PasswordInput'

/**
 * 修改密码表单：/settings、/change-password（强制改密）共用。
 * 规则：当前密码 + 新密码（≥ PASSWORD_MIN）+ 两次一致；成功后回调 onSuccess，
 * 失败按后端 error 展示（当前密码错误 / 新密码不符合规则）。
 */
export default function ChangePasswordForm({
  idPrefix = 'settings-password',
  submitLabel = '保存新密码',
  busyLabel = '正在保存…',
  onSuccess,
}) {
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)
  const formErrorRef = useRef(null)

  const ids = {
    currentPassword: `${idPrefix}-current`,
    newPassword: `${idPrefix}-new`,
    confirmPassword: `${idPrefix}-confirm`,
  }
  const errorId = `${idPrefix}-error`

  function focusField(field) {
    window.requestAnimationFrame(() => {
      const target = field ? document.getElementById(ids[field]) : formErrorRef.current
      target?.focus()
    })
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

  // 读取输入框当前值再校验：不依赖 React 合成事件是否同步刷新状态。
  function currentValues() {
    const pick = (field) => {
      const element = typeof document !== 'undefined' ? document.getElementById(ids[field]) : null
      if (element && typeof element.value === 'string' && element.value !== '') return element.value
      return field === 'currentPassword' ? currentPassword : field === 'newPassword' ? newPassword : confirmPassword
    }
    return { currentPassword: pick('currentPassword'), newPassword: pick('newPassword'), confirmPassword: pick('confirmPassword') }
  }

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    const values = currentValues()
    const errors = validatePasswordChange(values)
    const firstField = ['currentPassword', 'newPassword', 'confirmPassword'].find((key) => errors[key])
    if (firstField) {
      setFieldErrors(errors)
      setFormError('')
      focusField(firstField)
      return
    }
    setBusy(true)
    setFieldErrors({})
    setFormError('')
    try {
      // 触发原生 change 事件，便于后续读取 DOM 值的兜底逻辑不被清空
      const submitValues = currentValues()
      if (!submitValues.currentPassword || !submitValues.newPassword) throw new Error('请输入当前密码与新密码。')
      await changePassword({ currentPassword: submitValues.currentPassword, newPassword: submitValues.newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      setBusy(false)
      onSuccess?.()
    } catch (error) {
      setBusy(false)
      const message = error?.message || '修改密码失败，请稍后重试。'
      let field = ''
      if (/当前密码/.test(message)) field = 'currentPassword'
      else if (/新密码|至少需要 12|密码需为/.test(message)) field = 'newPassword'
      if (field) setFieldErrors({ [field]: message })
      else {
        setFormError(message)
        focusField('')
      }
    }
  }

  const inputProps = (field) => ({
    id: ids[field],
    autoComplete: field === 'currentPassword' ? 'current-password' : 'new-password',
    value: field === 'currentPassword' ? currentPassword : field === 'newPassword' ? newPassword : confirmPassword,
    onChange: (event) => {
      const value = event.target.value
      if (field === 'currentPassword') setCurrentPassword(value)
      else if (field === 'newPassword') setNewPassword(value)
      else setConfirmPassword(value)
      clearField(field)
    },
    maxLength: 256,
    required: true,
    disabled: busy,
    'aria-invalid': Boolean(fieldErrors[field]),
    'aria-describedby': fieldErrors[field] ? `${ids[field]}-error` : undefined,
  })

  return (
    <form className="password-form" onSubmit={submit} noValidate>
      <div className="field-block">
        <label htmlFor={ids.currentPassword}>当前密码</label>
        <PasswordInput
          label="当前密码"
          {...inputProps('currentPassword')}
        />
        {fieldErrors.currentPassword && (
          <p id={`${ids.currentPassword}-error`} className="field-error" role="alert">
            {fieldErrors.currentPassword}
          </p>
        )}
      </div>
      <div className="field-block">
        <label htmlFor={ids.newPassword}>新密码</label>
        <PasswordInput
          label="新密码"
          placeholder={`至少 ${PASSWORD_MIN} 个字符`}
          {...inputProps('newPassword')}
        />
        {fieldErrors.newPassword && (
          <p id={`${ids.newPassword}-error`} className="field-error" role="alert">
            {fieldErrors.newPassword}
          </p>
        )}
      </div>
      <div className="field-block">
        <label htmlFor={ids.confirmPassword}>确认新密码</label>
        <PasswordInput
          label="确认新密码"
          {...inputProps('confirmPassword')}
        />
        {fieldErrors.confirmPassword && (
          <p id={`${ids.confirmPassword}-error`} className="field-error" role="alert">
            {fieldErrors.confirmPassword}
          </p>
        )}
      </div>
      {formError && (
        <p id={errorId} className="field-error" role="alert" tabIndex={-1} ref={formErrorRef}>
          {formError}
        </p>
      )}
      <p className="password-form-hint">
        修改成功后所有设备上的登录会话都会失效，需要使用新密码重新登录。
      </p>
      <button type="submit" className="btn primary" disabled={busy}>
        {busy ? busyLabel : submitLabel}
      </button>
    </form>
  )
}
