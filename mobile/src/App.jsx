import { useEffect, useRef } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import MobileLayout from './components/MobileLayout'
import MobileRaceList from './pages/MobileRaceList'
import MobileRaceDetail from './pages/MobileRaceDetail'
import MobileMyRaces from './pages/MobileMyRaces'
import MobileDataMigration from './pages/MobileDataMigration'
import MobileRegisterPage from './pages/MobileRegisterPage'
import MobileLoginPage from './pages/MobileLoginPage'

export default function App() {
  const raceListSnapshot = useRef(null)

  useEffect(() => {
    // The feed restores its scroll position after the saved cards are rendered.
    const previous = window.history.scrollRestoration
    window.history.scrollRestoration = 'manual'
    return () => {
      window.history.scrollRestoration = previous
    }
  }, [])

  return (
    <Routes>
      <Route element={<MobileLayout />}>
        <Route path="/" element={<MobileRaceList snapshotRef={raceListSnapshot} />} />
        <Route path="/register" element={<MobileRegisterPage />} />
        <Route path="/login" element={<MobileLoginPage />} />
        <Route path="/my-races" element={<MobileMyRaces />} />
        <Route path="/data-migration" element={<MobileDataMigration />} />
        <Route path="/races/:id" element={<MobileRaceDetail />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
