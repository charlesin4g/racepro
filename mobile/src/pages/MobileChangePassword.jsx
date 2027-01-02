import { Link, Navigate, useNavigate } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import { useDocumentTitle } from '../useDocumentTitle'
import MobileChangePasswordForm from '../components/MobileChangePasswordForm'

// 强制改密页（mustChangePassword）与普通改密入口：强制态下 MobileLayout 只放行本页与 /login。
// 改密成功后用新密码自动重新登录（auth.changePassword）；若自动登录失败则回 /login 用新密码登录。
export default function MobileChangePassword() {
  const { session, isLoggedIn, logout } = useMobileAuth()
  const navigate = useNavigate()
  const forced = session.mustChangePassword === true
  useDocumentTitle(forced ? '修改初始密码' : '修改密码')

  function handleSuccess({ reloggedIn }) {
    if (reloggedIn) {
      navigate('/', { replace: true })
      return
    }
    navigate('/login', {
      replace: true,
      state: { notice: '密码已修改，请使用新密码重新登录。' },
    })
  }

  async function handleLogout() {
    try {
      await logout()
    } catch {
      // logout 已在 finally 中清理本地登录态
    }
    navigate('/login', { replace: true })
  }

  if (session.loading) {
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">修改密码</h1>
        正在检查登录状态…
      </section>
    )
  }

  if (!isLoggedIn) return <Navigate to="/login" replace />

  if (forced) {
    return (
      <div className="mobile-profile-page mobile-change-password-page">
        <section className="mobile-profile-head">
          <p className="mobile-profile-eyebrow">账号安全 · 首次登录</p>
          <h1>请先修改初始密码</h1>
          <p className="mobile-profile-sub">
            你正在使用管理员发放的临时密码。修改为新密码后，该临时密码立即失效；完成修改前无法使用其他功能。
          </p>
        </section>
        <section className="mobile-profile-card" aria-label="修改初始密码">
          <h2>修改初始密码</h2>
          <p className="mobile-profile-hint">
            输入当前密码（即临时密码），设置一个至少 12 个字符的新密码。修改成功后所有设备都需要用新密码重新登录。
          </p>
          <MobileChangePasswordForm
            idPrefix="forced-password"
            submitLabel="修改密码并继续"
            busyLabel="正在修改…"
            onSuccess={handleSuccess}
          />
          <div className="mobile-profile-links">
            <button type="button" className="mobile-auth-link" onClick={handleLogout}>
              退出登录，换一个账号
            </button>
          </div>
        </section>
      </div>
    )
  }

  return (
    <div className="mobile-profile-page mobile-change-password-page">
      <section className="mobile-profile-head">
        <p className="mobile-profile-eyebrow">账号安全</p>
        <h1>修改密码</h1>
        <p className="mobile-profile-sub">
          修改成功后所有设备上的登录会话都会失效，需要使用新密码重新登录。
        </p>
      </section>
      <section className="mobile-profile-card" aria-label="修改密码">
        <MobileChangePasswordForm idPrefix="standalone-password" onSuccess={handleSuccess} />
        <div className="mobile-profile-links">
          <Link className="mobile-auth-link" to="/settings">返回设置</Link>
          <Link className="mobile-auth-link" to="/">返回赛事广场</Link>
        </div>
      </section>
    </div>
  )
}
