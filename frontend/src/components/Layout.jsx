import { useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { IconGrid, IconLogo, IconSearch, IconStar } from './Icons'
import { useApp } from '../context/AppContext'

function Navbar() {
  const navigate = useNavigate()
  const location = useLocation()
  const [query, setQuery] = useState('')
  const { myRaces } = useApp()

  const onListRoute =
    location.pathname === '/' || location.pathname.startsWith('/races/')
  const onMyRacesRoute =
    location.pathname === '/my-races' ||
    (location.pathname === '/' && location.hash === '#my-races')

  function handleSearch(event) {
    event.preventDefault()
    const trimmed = query.trim()
    navigate(trimmed ? `/?q=${encodeURIComponent(trimmed)}` : '/')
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
          <Link to="/" className={`nav-link${onListRoute ? ' active' : ''}`}>
            <IconGrid size={15} />
            赛事广场
          </Link>
          <Link to="/#my-races" className={`nav-link${onMyRacesRoute ? ' active' : ''}`}>
            <IconStar size={13} />
            我的赛事
            {myRaces.length > 0 && <span className="nav-count">{myRaces.length}</span>}
          </Link>
        </nav>

        <div className="nav-spacer" />

        <form className="nav-search" onSubmit={handleSearch} role="search">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索赛事名称、城市…"
            aria-label="搜索赛事"
          />
          <button
            type="submit"
            className="nav-search-btn"
            aria-label="提交搜索"
          >
            <IconSearch size={15} />
          </button>
        </form>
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
  return (
    <>
      <Navbar />
      <main className="wrap main-content">
        <Outlet />
      </main>
      <Footer />
    </>
  )
}
