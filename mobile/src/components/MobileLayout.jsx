import { Glass } from 'glisse'
import { Link, Outlet } from 'react-router-dom'
import { IconLogo } from './Icons'

export default function MobileLayout() {
  return (
    <div className="mobile-shell" data-theme="light">
      <div className="mobile-backdrop" data-glisse-backdrop="" aria-hidden="true" />

      <header className="mobile-header">
        <Glass variant="regular" tint="#e8faff" className="mobile-header-glass">
          <Link to="/" className="mobile-brand" aria-label="RacePro 首页">
            <span className="mobile-brand-badge">
              <IconLogo size={17} />
            </span>
            <span className="mobile-brand-text">
              <span className="mobile-brand-name">
                Race<span>Pro</span>
              </span>
              <span className="mobile-brand-sub">越野 · 马拉松赛事</span>
            </span>
          </Link>

          <span className="mobile-header-season">
            <span className="mobile-season-dot" />
            赛事广场
          </span>
        </Glass>
      </header>

      <main className="mobile-main">
        <Outlet />
      </main>
    </div>
  )
}
