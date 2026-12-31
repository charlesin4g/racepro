import { Link } from 'react-router-dom'
import { IconCheck, IconSettings, IconShield } from '../components/Icons'
import { useApp } from '../context/AppContext'
import ChangePasswordForm from '../components/ChangePasswordForm'

const THEME_OPTIONS = [
  { key: 'classic', label: '经典主题', desc: '默认的 RacePro 界面风格。' },
  { key: 'trail', label: '山野日历', desc: '越野赛数据看板风格。' },
]

/** 独立的「设置」页面：外观主题切换与账号安全（修改密码）。 */
export default function Settings() {
  const { isLoggedIn, session, theme, setTheme, openLogin, passwordNotice, finishPasswordChange } = useApp()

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
          <p>切换外观主题，立即生效并保存在当前浏览器。</p>
        </div>
      </section>

      <section className="panel form-panel profile-section">
        <h2><IconSettings size={16} /> 外观主题</h2>
        <p className="form-section-desc">主题保存在当前浏览器，下次打开自动沿用。</p>
        <div className="settings-theme-options">
          {THEME_OPTIONS.map((option) => (
            <button
              key={option.key}
              type="button"
              className={`settings-theme-option${theme === option.key ? ' active' : ''}`}
              aria-pressed={theme === option.key}
              onClick={() => setTheme(option.key)}
            >
              <span className="settings-theme-option-label">
                {option.label}
                {theme === option.key && <IconCheck size={13} />}
              </span>
              <span className="settings-theme-option-desc">{option.desc}</span>
            </button>
          ))}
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
