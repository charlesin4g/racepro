import { IconCheck, IconSettings } from '../components/Icons'
import { useApp } from '../context/AppContext'

const THEME_OPTIONS = [
  { key: 'classic', label: '经典主题', desc: '默认的 RacePro 界面风格。' },
  { key: 'trail', label: '山野日历', desc: '越野赛数据看板风格的新主题。' },
]

/** 独立的「设置」页面：目前只收纳外观主题切换，后续设置项在此扩展。 */
export default function Settings() {
  const { isLoggedIn, session, theme, setTheme, openLogin } = useApp()

  if (session.loading) {
    return <section className="empty-state" role="status">正在检查登录状态…</section>
  }

  if (!isLoggedIn) {
    return (
      <section className="empty-state">
        <IconSettings size={28} />
        <h1>请先登录</h1>
        <p>登录后才能管理个人设置。</p>
        <div className="profile-state-actions">
          <button type="button" className="btn primary" onClick={openLogin}>登录</button>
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
          <span className="eyebrow"><IconSettings size={12} /> 账户中心 · 设置</span>
          <h1>设置</h1>
          <p>管理账号的外观与使用偏好，切换后立即生效并自动保存。</p>
        </div>
      </section>

      <section className="panel form-panel profile-section">
        <h2><IconSettings size={16} /> 外观主题</h2>
        <p className="form-section-desc">除了账号菜单，也可以在这里切换 RacePro 的界面主题。</p>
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
    </div>
  )
}
