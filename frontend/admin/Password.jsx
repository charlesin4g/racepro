import { useState } from 'react'
import { Link } from 'react-router-dom'
import { request } from '../src/api'

export default function Password({ username, onChanged }) {
  const [error, report] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(event) {
    event.preventDefault()
    const { currentPassword, newPassword, confirmation } = Object.fromEntries(
      new FormData(event.currentTarget),
    )
    if (newPassword.trim().length < 12)
      return report('新密码至少需要 12 个字符。')
    if (newPassword !== confirmation) return report('两次输入的新密码不一致。')
    if (currentPassword === newPassword)
      return report('新密码不能与当前密码相同。')
    setBusy(true)
    report('')
    try {
      await request('auth/password', 'POST', { currentPassword, newPassword })
      onChanged()
    } catch (e) {
      report(e.message)
      setBusy(false)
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
        <label>
          当前密码
          <input
            type="password"
            name="currentPassword"
            autoComplete="current-password"
            maxLength={256}
            required
            autoFocus
          />
        </label>
        <label>
          新密码
          <input
            type="password"
            name="newPassword"
            autoComplete="new-password"
            placeholder="至少 12 个字符"
            maxLength={256}
            required
          />
        </label>
        <label>
          确认新密码
          <input
            type="password"
            name="confirmation"
            autoComplete="new-password"
            maxLength={256}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? '正在保存…' : '保存新密码'}
        </button>
        <Link className="back" to="/">
          取消
        </Link>
      </form>
    </section>
  )
}
