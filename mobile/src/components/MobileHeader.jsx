import { Glass } from 'glisse'
import MobileAccountMenu from './MobileAccountMenu'
import { IconLogo } from './Icons'

export default function MobileHeader() {
  return (
    <header className="mobile-header">
      <Glass variant="regular" tint="#e8faff" className="mobile-header-glass">
        <div className="mobile-header-main">
          <a href="/m/" className="mobile-brand" aria-label="RacePro 首页">
            <span className="mobile-brand-badge">
              <IconLogo size={17} />
            </span>
            <span className="mobile-brand-text">
              <span className="mobile-brand-name">
                Race<span>Pro</span>
              </span>
              <span className="mobile-brand-sub">越野 · 马拉松赛事</span>
            </span>
          </a>
          <MobileAccountMenu />
        </div>
      </Glass>
    </header>
  )
}
