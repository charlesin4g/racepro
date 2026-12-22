import { useEffect, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { IconGrid, IconLogo, IconSearch, IconShield, IconStar } from './Icons'
import { useApp } from '../context/AppContext'
import LoginDialog from './LoginDialog'

function Navbar({ myRacesQuery, setMyRacesQuery }) {
  const navigate = useNavigate()
  const location = useLocation()
  const [query, setQuery] = useState('')
  const { myRaces, isLoggedIn, session, openLogin, logout } = useApp()
  const username = session.username

  const onMyRacesList = location.pathname === '/my-races' ||
    (location.pathname === '/' && location.hash === '#my-races')
  const onMyRacesRoute = onMyRacesList ||
    (location.pathname === '/' && location.hash.startsWith('#my-race/'))
  const onListRoute =
    !onMyRacesRoute && (location.pathname === '/' || location.pathname.startsWith('/races/'))
  const myRacesHref = isLoggedIn ? '/#my-races' : '/'

  function handleSearch(event) {
    event.preventDefault()
    if (onMyRacesList) return
    const trimmed = query.trim()
    navigate(trimmed ? `/?q=${encodeURIComponent(trimmed)}` : '/')
    setQuery('')
  }

  async function handleLogout() {
    try {
      await logout()
      if (onMyRacesRoute) navigate('/')
    } catch {
      // 退出失败时保持当前页面
    }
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
          <Link to="/" className={`nav-link${onListRoute ? ' active' : ''}`}>
            <IconGrid size={15} />
            赛事广场
          </Link>
          <Link
            to={myRacesHref}
            className={`nav-link nav-link-my-races${!isLoggedIn ? ' locked' : ''}${onMyRacesRoute ? ' active' : ''}`}
            aria-disabled={!isLoggedIn}
            title={isLoggedIn ? '我的赛事' : '登录后才能查看我的赛事'}
            onClick={(event) => {
              if (!isLoggedIn) {
                event.preventDefault()
                openLogin()
              }
            }}
          >
            <IconStar size={13} />
            我的赛事
            {isLoggedIn && myRaces.length > 0 && <span className="nav-count">{myRaces.length}</span>}
          </Link>
        </nav>

        <div className="nav-spacer" />

        <form className={`nav-search${onMyRacesList ? ' nav-search-my-races' : ''}`} onSubmit={handleSearch} role="search">
          <input
            value={onMyRacesList ? myRacesQuery : query}
            onChange={(event) => onMyRacesList ? setMyRacesQuery(event.target.value) : setQuery(event.target.value)}
            placeholder={onMyRacesList ? '搜索我的赛事或城市…' : '搜索赛事名称、城市…'}
            aria-label={onMyRacesList ? '搜索我的赛事' : '搜索赛事'}
          />
          <button
            type="submit"
            className="nav-search-btn"
            aria-label="提交搜索"
          >
            <IconSearch size={15} />
          </button>
        </form>

        {isLoggedIn ? (
          <div className="nav-account">
            <span className="nav-user" title={`已登录：${username}`}>
              <IconShield size={13} />
              {username}
            </span>
            <button type="button" className="btn nav-auth-btn" onClick={handleLogout}>
              退出登录
            </button>
          </div>
        ) : (
          <button type="button" className="btn primary nav-auth-btn" onClick={openLogin}>
            登录
          </button>
        )}
      </div>
    </header>
  )
}

function Footer() {
  return (
    <footer className="site-footer">
      <span>赛事助手 · 越野与马拉松报名信息聚合</span>
      <span>报名请以主办方公告为准</span>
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
