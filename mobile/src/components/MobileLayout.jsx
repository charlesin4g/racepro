import { Outlet } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import MobileHeader from './MobileHeader'

export default function MobileLayout() {
  const { theme } = useMobileAuth()
  return (
    <div className="mobile-shell" data-theme={theme}>
      <div className="mobile-backdrop" data-glisse-backdrop="" aria-hidden="true" />

      <MobileHeader />

      <main className="mobile-main">
        <Outlet />
      </main>
    </div>
  )
}
