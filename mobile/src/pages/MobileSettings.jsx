import { useState } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import { useDocumentTitle } from '../useDocumentTitle'
import MobileChangePasswordForm from '../components/MobileChangePasswordForm'

// 设置页：仅账号安全（修改密码），全站固定山野日历主题，无主题切换。
export default function MobileSettings() {
  const { session, isLoggedIn } = useMobileAuth()
  const navigate = useNavigate()
  const [message, setMessage] = useState('')
  useDocumentTitle('设置')

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">设置</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) return <Navigate to="/login" replace />

  return (
    <div className="mobile-profile-page mobile-settings-page">
      <section className="mobile-profile-head">
        <p className="mobile-profile-eyebrow">个人中心 · 设置</p>
        <h1>设置</h1>
        <p className="mobile-profile-sub">管理账号安全，修改登录密码。</p>
      </section>

      <section className="mobile-profile-card" aria-labelledby="m-settings-password-title">
        <h2 id="m-settings-password-title">修改密码</h2>
        <p className="mobile-profile-hint">
          修改成功后所有设备上的登录会话都会失效，需要使用新密码重新登录。
        </p>
        {message && <p className="mobile-auth-success" role="status">{message}</p>}
        {session.mustChangePassword ? (
          <p className="mobile-profile-hint">
            当前账号需要先修改初始密码。
            <Link className="mobile-auth-link" to="/change-password">前往修改初始密码</Link>
          </p>
        ) : (
          <MobileChangePasswordForm
            idPrefix="settings-password"
            onSuccess={({ reloggedIn }) => {
              if (reloggedIn) setMessage('密码已修改。')
              else navigate('/login', {
                replace: true,
                state: { notice: '密码已修改，请使用新密码重新登录。' },
              })
            }}
          />
        )}
      </section>
    </div>
  )
}
