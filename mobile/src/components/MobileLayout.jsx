import { useEffect, useRef } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { useMobileAuth } from '../auth'
import { syncSession } from '../myRacesStore'
import MobileHeader from './MobileHeader'
import MobileSyncNotice from './MobileSyncNotice'

export default function MobileLayout() {
  const { theme, isLoggedIn, session } = useMobileAuth()
  const { pathname } = useLocation()
  const mainRef = useRef(null)
  const previousPath = useRef(pathname)
  const username = isLoggedIn ? session.username : null

  // 登录账号变化时同步服务端个人赛事与迁移状态；退出登录时清空内存中的账号数据。
  useEffect(() => {
    syncSession(username)
  }, [username])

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
      <MobileSyncNotice />

      <main id="main-content" className="mobile-main" tabIndex={-1} ref={mainRef}>
        <Outlet />
      </main>
    </div>
  )
}
