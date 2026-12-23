import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import RaceList from './pages/RaceList'
import MyRaces from './pages/MyRaces'
import MyRaceDetail from './pages/MyRaceDetail'
import RaceDetail from './pages/RaceDetail'
import Profile from './pages/Profile'
import NotFound from './pages/NotFound'
import { useApp } from './context/AppContext'

function Root() {
  const { hash } = useLocation()
  const { isLoggedIn, session, openLogin } = useApp()

  const personalRaceId = hash.startsWith('#my-race/') ? hash.slice('#my-race/'.length) : ''
  if (hash === '#my-races' || personalRaceId) {
    if (session.loading) return <section className="empty-state">正在检查登录状态…</section>
    if (!isLoggedIn) {
      return (
        <section className="empty-state" role="alert">
          <h1>请先登录</h1>
          <p>登录后才能查看「我的赛事」标签页。</p>
          <button type="button" className="btn primary" onClick={openLogin}>登录</button>
        </section>
      )
    }
    if (personalRaceId) {
      let raceId
      try { raceId = decodeURIComponent(personalRaceId) } catch { raceId = personalRaceId }
      return <MyRaceDetail raceId={raceId} />
    }
    return <MyRaces />
  }
  return <RaceList />
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Root />} />
        <Route path="/my-races" element={<Navigate to="/#my-races" replace />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/races/:id" element={<RaceDetail />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
