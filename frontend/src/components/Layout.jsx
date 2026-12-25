import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { IconChart, IconGrid, IconLogo, IconSearch, IconShield, IconStar } from './Icons'
import { useApp } from '../context/AppContext'
import { ROLES } from '../data/roles'
import AccountMenu from './AccountMenu'
import LoginDialog from './LoginDialog'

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
  const onOverviewRoute = location.pathname === '/' && !onMyRacesRoute && location.hash !== '#register'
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

  return (
    <header>
      <div className="wrap nav">
        <Link to="/" className="brand" aria-label="赛事助手首页">
          <span className="brand-mark">
            <IconLogo size={20} />
          </span>
          <span className="brand-name">
            赛事<span>助手</span>
          </span>
        </Link>

        <nav className="nav-links" aria-label="主导航">
          <Link to="/" className={`nav-link${onOverviewRoute ? ' active' : ''}`}>
            <IconChart size={15} />
            赛事总览
          </Link>
          <Link to="/races" className={`nav-link${onListRoute ? ' active' : ''}`}>
            <IconGrid size={15} />
            赛事广场
          </Link>
          {(isRunner || isAdmin) && (
            <Link
              to="/#my-races"
              className={`nav-link nav-link-my-races${onMyRacesRoute ? ' active' : ''}`}
            >
              <IconStar size={13} />
              我的赛事
              {myRaces.length > 0 && <span className="nav-count">{myRaces.length}</span>}
            </Link>
          )}
          {isAdmin && (
            <Link to="/admin" className={`nav-link${onAdminRoute ? ' active' : ''}`}>
              <IconShield size={15} />
              赛事管理
            </Link>
          )}
        </nav>

        <div className="nav-spacer" />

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

function Footer() {
  const [version, setVersion] = useState('')
  useEffect(() => {
    let cancelled = false
    fetch('/status.json')
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => { if (!cancelled && data?.version) setVersion(data.version) })
      .catch(() => {})
    return () => { cancelled = true }
  }, [])
  return (
    <footer className="site-footer">
      <span>赛事助手 · 越野与马拉松报名信息聚合</span>
      <span>报名请以主办方公告为准{version ? ` · v${version}` : ''}</span>
    </footer>
  )
}

export default function Layout() {
  const [myRacesQuery, setMyRacesQuery] = useState('')
  const location = useLocation()
  const onMyRacesRoute = location.pathname === '/my-races' ||
    (location.pathname === '/' && location.hash === '#my-races')
  useEffect(() => {
    if (!onMyRacesRoute) setMyRacesQuery('')
  }, [onMyRacesRoute])

  return (
    <>
      <Navbar myRacesQuery={myRacesQuery} setMyRacesQuery={setMyRacesQuery} />
      <main className="wrap main-content">
        <Outlet context={{ myRacesQuery, setMyRacesQuery }} />
      </main>
      <Footer />
      <LoginDialog />
    </>
  )
}
