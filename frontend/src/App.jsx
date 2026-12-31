import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import RaceOverview from './pages/RaceOverview'
import RaceList from './pages/RaceList'
import MyRaces from './pages/MyRaces'
import MyRaceDetail from './pages/MyRaceDetail'
import RaceDetail from './pages/RaceDetail'
import Profile from './pages/Profile'
import Settings from './pages/Settings'
import NotFound from './pages/NotFound'
import RegisterPage from './pages/RegisterPage'
import Releases from './pages/Releases'
import Training from './pages/Training'
import Gear from './pages/Gear'
import DataMigration from './pages/DataMigration'
import ChangePassword from './pages/ChangePassword'
import RequireRole, { GuestOnly } from './components/RequireRole'
import { useApp } from './context/AppContext'
import { ROLES, ROUTES, resolveHashRoute } from './data/roles'

// Lazy-loaded so the admin bundle is only fetched when an admin navigates
// into /admin/*; this is the same AdminApp module used by the standalone
// frontend/admin entry point, so there is a single source of admin UI code.
const AdminApp = lazy(() => import('./admin/AdminApp'))

function Root() {
  const { hash, search } = useLocation()
  const { role } = useApp()
  const route = resolveHashRoute(hash)

  // Single hash-route dispatch point: every hash page is resolved here.
  switch (route.name) {
    case 'register':
      return <GuestOnly><RegisterPage /></GuestOnly>
    case 'my-races':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><MyRaces /></RequireRole>
    case 'my-race-detail':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><MyRaceDetail raceId={route.params.raceId} /></RequireRole>
    case 'releases':
      return <Releases />
    case 'training':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><Training /></RequireRole>
    case 'gear':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><Gear /></RequireRole>
    case 'data-migration':
      return <RequireRole role={[ROLES.RUNNER, ROLES.ADMIN]}><DataMigration /></RequireRole>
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
        <Route path={ROUTES.CHANGE_PASSWORD} element={<ChangePassword />} />
        <Route path={ROUTES.RACE_DETAIL} element={<RaceDetail />} />
        <Route
          path="/admin/*"
          element={
            <Suspense fallback={<div className="empty-state" role="status">加载中…</div>}>
              <AdminApp embedded />
            </Suspense>
          }
        />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
