import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import RaceOverview from './pages/RaceOverview'
import RaceList from './pages/RaceList'
import MyRaces from './pages/MyRaces'
import MyRaceDetail from './pages/MyRaceDetail'
import MyResults from './pages/MyResults'
import RaceDetail from './pages/RaceDetail'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import NotFound from './pages/NotFound'
import RegisterPage from './pages/RegisterPage'
import RequireRole, { GuestOnly } from './components/RequireRole'
import { useApp } from './context/AppContext'
import { ROLES, ROUTES, resolveHashRoute } from './data/roles'

function Root() {
  const { hash, search } = useLocation()
  const { role } = useApp()
  const route = resolveHashRoute(hash)

  // Single hash-route dispatch point; phase 00 only implements the routes below.
  switch (route.name) {
    case 'register':
      return <GuestOnly><RegisterPage /></GuestOnly>
    case 'my-races':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><MyRaces /></RequireRole>
    case 'my-race-detail':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><MyRaceDetail raceId={route.params.raceId} /></RequireRole>
    case 'results':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><MyResults /></RequireRole>
    case 'home':
      // Legacy plaza bookmarks such as /?q=... or /?status=open used to render RaceList on root.
      if (search) return <Navigate to={{ pathname: '/races', search }} replace />
      return <RaceOverview />
    default:
      return <NotFound />
  }
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Root />} />
        <Route path="/races" element={<RaceList />} />
        <Route path="/my-races" element={<Navigate to="/#my-races" replace />} />
        <Route path={ROUTES.PROFILE} element={<Profile />} />
        <Route path={ROUTES.SETTINGS} element={<Settings />} />
        <Route path={ROUTES.RACE_DETAIL} element={<RaceDetail />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
