import { Link } from 'react-router-dom'
import { IconSettings, IconShield } from '../components/Icons'
import { useApp } from '../context/AppContext'
import ChangePasswordForm from '../components/ChangePasswordForm'

/** 独立的「设置」页面：账号安全（修改密码）。全站固定使用山野日历主题，不再提供主题切换。 */
export default function Settings() {
  const { isLoggedIn, session, openLogin, passwordNotice, finishPasswordChange } = useApp()

  if (session.loading) {
    return <section className="empty-state" role="status">正在检查登录状态…</section>
  }

  if (!isLoggedIn) {
    return (
      <section className="empty-state">
        <IconSettings size={28} />
        <h1>请先登录</h1>
        {passwordNotice
          ? <p className="settings-password-notice" role="status">{passwordNotice}</p>
          : <p>登录后才能管理个人设置。</p>}
        <div className="profile-state-actions">
          <button type="button" className="btn primary" onClick={openLogin}>
            {passwordNotice ? '使用新密码登录' : '登录'}
          </button>
        </div>
      </section>
    )
  }

  return (
    <div className="profile-page">
      <div className="crumb">
        <span className="now">设置</span>
      </div>

      <section className="hero profile-hero">
        <div>
          <span className="eyebrow"><IconSettings size={12} /> 个人中心 · 设置</span>
          <h1>设置</h1>
          <p>管理账号安全，修改登录密码。</p>
        </div>
      </section>

      <section className="panel form-panel profile-section settings-password" aria-labelledby="settings-password-title">
        <h2 id="settings-password-title"><IconShield size={16} /> 修改密码</h2>
        <p className="form-section-desc">
          修改成功后所有设备上的登录会话都会失效，需要使用新密码重新登录。
        </p>
        {passwordNotice && (
          <p className="settings-password-notice" role="status">{passwordNotice}</p>
        )}
        {session.mustChangePassword ? (
          <p className="settings-password-forced">
            当前账号需要先修改初始密码。
            <Link to="/change-password">前往修改初始密码</Link>
          </p>
        ) : passwordNotice ? (
          <div className="profile-state-actions">
            <button type="button" className="btn primary" onClick={openLogin}>使用新密码重新登录</button>
          </div>
        ) : (
          <ChangePasswordForm idPrefix="settings-password" onSuccess={finishPasswordChange} />
        )}
      </section>
    </div>
  )
}
