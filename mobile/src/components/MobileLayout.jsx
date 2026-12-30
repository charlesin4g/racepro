import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import MobileHeader from './MobileHeader'

export default function MobileLayout() {
  const { theme } = useMobileAuth()
  const { pathname } = useLocation()
  const mainRef = useRef(null)
  const previousPath = useRef(pathname)

  useEffect(() => {
    if (previousPath.current === pathname) return
    previousPath.current = pathname
    mainRef.current?.focus({ preventScroll: true })
  }, [pathname])

  function handleSkip(event) {
    event.preventDefault()
    const main = mainRef.current
    if (!main) return
    main.focus({ preventScroll: true })
    if (typeof main.scrollIntoView === 'function') main.scrollIntoView({ block: 'start' })
  }

  return (
    <div className="mobile-shell" data-theme={theme}>
      <a className="mobile-skip-link" href="#main-content" onClick={handleSkip}>
        跳到主要内容
      </a>
      <div className="mobile-backdrop" data-glisse-backdrop="" aria-hidden="true" />

      <MobileHeader />

      <main id="main-content" className="mobile-main" tabIndex={-1} ref={mainRef}>
        <Outlet />
      </main>
    </div>
  )
}
