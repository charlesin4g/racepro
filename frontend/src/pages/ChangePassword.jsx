import { Link } from 'react-router-dom'
import { useApp } from '../context/AppContext'
import ChangePasswordForm from '../components/ChangePasswordForm'
import { IconAlert, IconShield } from '../components/Icons'

/**
 * 强制改密页：跑者用管理员发放的一次性临时密码登录后（mustChangePassword === true），
 * 在完成改密之前会被引导并锁定在本页（Layout 会阻断其他导航）。
 * 外部路径 /change-password，刷新后仍处于强制改密态（状态来自 GET auth/session）。
 */
export default function ChangePassword() {
  const { session, finishPasswordChange, logout } = useApp()

  if (session.loading) {
    return <section className="empty-state" role="status">正在检查登录状态…</section>
  }
  if (!session.username) {
    return (
      <section className="empty-state">
        <IconShield size={28} />
        <h1>请先登录</h1>
        <p>登录后即可修改密码。</p>
        <div className="profile-state-actions">
          <Link className="btn primary" to="/settings">前往设置</Link>
          <Link className="btn" to="/">返回首页</Link>
        </div>
      </section>
    )
  }
  if (!session.mustChangePassword) {
    return (
      <section className="empty-state">
        <IconShield size={28} />
        <h1>无需强制修改密码</h1>
        <p>当前账号没有待完成的初始密码修改。</p>
        <div className="profile-state-actions">
          <Link className="btn primary" to="/settings">前往设置修改密码</Link>
          <Link className="btn" to="/">返回首页</Link>
        </div>
      </section>
    )
  }

  return (
    <div className="profile-page change-password-page">
      <section className="hero profile-hero">
        <div>
          <span className="eyebrow"><IconAlert size={12} /> 账号安全 · 首次登录</span>
          <h1>请先修改初始密码</h1>
          <p>你正在使用管理员发放的临时密码。修改为新密码后，该临时密码立即失效；完成修改前无法使用其他功能。</p>
        </div>
      </section>
      <section className="panel form-panel profile-section" aria-label="修改初始密码">
        <h2>修改初始密码</h2>
        <p className="form-section-desc">
          输入当前密码（即临时密码），设置一个至少 12 个字符的新密码。修改成功后所有设备都需要用新密码重新登录。
        </p>
        <ChangePasswordForm
          idPrefix="forced-password"
          submitLabel="修改密码并继续"
          onSuccess={finishPasswordChange}
        />
        <button type="button" className="btn change-password-logout" onClick={logout}>
          退出登录，换一个账号
        </button>
      </section>
    </div>
  )
}
