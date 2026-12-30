import { Link } from 'react-router-dom'
import { Glass } from 'glisse'
import MobileAccountMenu from './MobileAccountMenu'
import { IconLogo } from './Icons'
import { useMobileAuth } from '../auth'

export default function MobileHeader() {
  const { theme } = useMobileAuth()
  const tint = theme === 'trail' ? '#F3EFE5' : '#e8faff'
  return (
    <header className="mobile-header">
      <Glass variant="regular" tint={tint} className="mobile-header-glass">
        <div className="mobile-header-main">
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
          <MobileAccountMenu />
        </div>
      </Glass>
    </header>
  )
}
