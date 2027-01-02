import { useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { IconChart, IconGrid, IconLogo, IconRunner, IconSearch, IconShield, IconStar } from './Icons'
import { useApp } from '../context/AppContext'
import { resolveHashRoute } from '../data/roles'
import { fetchSiteStatus } from '../data/siteStatus'
import AccountMenu from './AccountMenu'
import LoginDialog from './LoginDialog'

export function documentTitleFor(location) {
  const { pathname, hash } = location
  if (pathname === '/') {
    switch (resolveHashRoute(hash).name) {
      case 'home': return '赛事总览 · RacePro'
      case 'register': return '注册 · RacePro'
      case 'my-races': return '我的赛事 · RacePro'
      case 'my-race-detail': return '我的赛事详情 · RacePro'
      case 'training': return '训练管理 · RacePro'
      case 'gear': return '装备管理 · RacePro'
      case 'data-migration': return '本地数据迁移 · RacePro'
      case 'releases': return '版本说明 · RacePro'
      default: return '页面不存在 · RacePro'
    }
  }
  if (pathname === '/races') return '赛事广场 · RacePro'
  if (pathname.startsWith('/races/')) return '赛事详情 · RacePro'
  if (pathname === '/my-races') return '我的赛事 · RacePro'
  if (pathname === '/profile') return '个人中心 · RacePro'
  if (pathname === '/settings') return '设置 · RacePro'
  if (pathname === '/change-password') return '修改初始密码 · RacePro'
  if (pathname === '/admin' || pathname.startsWith('/admin/')) return '赛事管理 · RacePro'
  return '页面不存在 · RacePro'
}

function Navbar({ myRacesQuery, setMyRacesQuery }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [query, setQuery] = useState('')
  const { myRaces, isLoggedIn, isRunner, isAdmin, openLogin } = useApp()

  const onMyRacesList = location.pathname === '/my-races' ||
    (location.pathname === '/' && location.hash === '#my-races')
  const onPersonalRoute = location.pathname === '/my-races' ||
    (location.pathname === '/' && (location.hash === '#my-races' || location.hash.startsWith('#my-race/')))
  const onMyRacesRoute = onPersonalRoute
  const onTrainingRoute = location.pathname === '/' && resolveHashRoute(location.hash).name === 'training'
  const onOverviewRoute = location.pathname === '/' && resolveHashRoute(location.hash).name === 'home' && !onMyRacesRoute
  const onListRoute = location.pathname === '/races' || location.pathname.startsWith('/races/')
  const onAdminRoute = location.pathname === '/admin' || location.pathname.startsWith('/admin/')
  const myRacesHref = (isRunner || isAdmin) ? '/#my-races' : '/'

  function handleSearch(event) {
    event.preventDefault()
    if (onMyRacesList) return
    const trimmed = query.trim()
    navigate(trimmed ? `/races?q=${encodeURIComponent(trimmed)}` : '/races')
    setQuery('')
  }

  function openMobileSearch() {
    const keyword = (onMyRacesList ? myRacesQuery : query).trim()
    navigate(keyword ? `/races?q=${encodeURIComponent(keyword)}` : '/races', {
      state: { focusSearch: true },
    })
  }

  return (
    <header>
      <div className="wrap nav">
        <Link to="/" className="brand" aria-label="RacePro 首页">
          <span className="brand-mark">
            <IconLogo size={20} />
          </span>
          <span className="brand-name">
            Race<span>Pro</span>
          </span>
        </Link>

        <nav className="nav-links" aria-label="主导航">
          <Link
            to="/"
            className={`nav-link${onOverviewRoute ? ' active' : ''}`}
            aria-current={onOverviewRoute ? 'page' : undefined}
          >
            <IconChart size={15} />
            赛事总览
          </Link>
          <Link
            to="/races"
            className={`nav-link${onListRoute ? ' active' : ''}`}
            aria-current={onListRoute ? 'page' : undefined}
          >
            <IconGrid size={15} />
            赛事广场
          </Link>
          {(isRunner || isAdmin) && (
            <Link
              to="/#my-races"
              className={`nav-link nav-link-my-races${onMyRacesRoute ? ' active' : ''}`}
              aria-current={onMyRacesRoute ? 'page' : undefined}
            >
              <IconStar size={13} />
              我的赛事
              {myRaces.length > 0 && <span className="nav-count">{myRaces.length}</span>}
            </Link>
          )}
          {(isRunner || isAdmin) && (
            <Link
              to="/#training"
              className={`nav-link${onTrainingRoute ? ' active' : ''}`}
              aria-current={onTrainingRoute ? 'page' : undefined}
            >
              <IconRunner size={15} />
              训练管理
            </Link>
          )}
          {isAdmin && (
            <Link to="/admin" className={`nav-link${onAdminRoute ? ' active' : ''}`} aria-current={onAdminRoute ? 'page' : undefined}>
              <IconShield size={15} />
              赛事管理
            </Link>
          )}
        </nav>

        <div className="nav-spacer" />

        {!onMyRacesList && (
          <button
            type="button"
            className="nav-search-trigger"
            aria-label="搜索赛事"
            onClick={openMobileSearch}
          >
            <IconSearch size={17} />
          </button>
        )}

        <form className={`nav-search${onMyRacesList ? ' nav-search-my-races' : ''}`} onSubmit={handleSearch} role="search">
          <input
            value={onMyRacesList ? myRacesQuery : query}
            onChange={(event) => onMyRacesList ? setMyRacesQuery(event.target.value) : setQuery(event.target.value)}
            placeholder={onMyRacesList ? '搜索我的赛事或城市…' : '搜索赛事名称、城市…'}
            aria-label={onMyRacesList ? '搜索我的赛事' : '搜索赛事'}
            disabled={onPersonalRoute && !isRunner && !isAdmin}
          />
          <button
            type="submit"
            className="nav-search-btn"
            aria-label="提交搜索"
          >
            <IconSearch size={15} />
          </button>
        </form>

        {!isLoggedIn && (
          <div className="nav-auth-actions">
            <Link to="/#register" className="btn nav-register-btn">注册</Link>
            <button type="button" className="btn primary nav-auth-btn" onClick={openLogin}>登录</button>
          </div>
        )}
        <div className="nav-account"><AccountMenu /></div>
      </div>
    </header>
  )
}

export function Footer() {
  const [version, setVersion] = useState('')
  useEffect(() => {
    let cancelled = false
    fetchSiteStatus()
      .then((data) => { if (!cancelled && data?.version) setVersion(String(data.version)) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])
  const versionLabel = version ? (version.startsWith('v') ? version : `v${version}`) : ''
  return (
    <footer className="site-footer">
      <span>RacePro · 越野与马拉松报名信息聚合</span>
      <span>
        报名请以主办方公告为准
        {versionLabel && (
          <>
            {' · '}
            <Link to="/#releases" className="site-footer-version" aria-label={`查看版本说明：${versionLabel}`}>
              {versionLabel}
            </Link>
          </>
        )}
      </span>
    </footer>
  )
}

export default function Layout() {
  const [myRacesQuery, setMyRacesQuery] = useState('')
  const location = useLocation()
  const navigationType = useNavigationType()
  const mainRef = useRef(null)
  const lastRouteRef = useRef(null)
  const navigate = useNavigate()
  const { session } = useApp()
  // B：使用一次性临时密码登录（mustChangePassword）后，必须先完成改密；
  // 期间点击其他功能会被引导回 /change-password，刷新后仍保持该状态。
  const forcedChange = Boolean(session?.username) && session?.mustChangePassword === true
  const onChangePasswordRoute = location.pathname === '/change-password'
  useEffect(() => {
    if (forcedChange && !onChangePasswordRoute) navigate('/change-password', { replace: true })
  }, [forcedChange, onChangePasswordRoute, navigate])
  const onMyRacesRoute = location.pathname === '/my-races' ||
    (location.pathname === '/' && location.hash === '#my-races')
  useEffect(() => {
    if (!onMyRacesRoute) setMyRacesQuery('')
  }, [onMyRacesRoute])

  const routeKey = `${location.pathname}${location.hash}`
  useEffect(() => {
    document.title = documentTitleFor(location)
  }, [location.pathname, location.hash])

  useEffect(() => {
    const previousRoute = lastRouteRef.current
    lastRouteRef.current = routeKey
    // First mount keeps the browser's initial position and focus; POP lets the
    // browser restore history scroll position.
    if (previousRoute === null || previousRoute === routeKey) return
    if (navigationType === 'POP') return
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    // Register opens as a dialog and focuses its own username field.
    if (location.hash === '#register' || location.state?.focusSearch) return
    mainRef.current?.focus({ preventScroll: true })
  }, [routeKey, navigationType, location.hash, location.state])

  return (
    <>
      <a
        className="skip-link"
        href="#main-content"
        onClick={(event) => {
          event.preventDefault()
          mainRef.current?.focus()
          mainRef.current?.scrollIntoView({ block: 'start' })
        }}
      >
        跳到主要内容
      </a>
      <Navbar myRacesQuery={myRacesQuery} setMyRacesQuery={setMyRacesQuery} />
      <main id="main-content" tabIndex={-1} ref={mainRef} className="wrap main-content">
        <Outlet context={{ myRacesQuery, setMyRacesQuery }} />
      </main>
      {forcedChange && !onChangePasswordRoute && (
        <div className="password-block-overlay" role="alert">
          <div className="password-block-panel">
            <h2>请先修改初始密码</h2>
            <p>当前账号使用临时密码登录，完成修改前无法使用其他功能。</p>
            <Link className="btn primary" to="/change-password" onClick={(event) => event.click()}>前往修改初始密码</Link>
          </div>
        </div>
      )}
      <Footer />
      <LoginDialog />
    </>
  )
}
