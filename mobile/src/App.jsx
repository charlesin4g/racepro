import { useEffect, useRef } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import MobileLayout from './components/MobileLayout'
import MobileRaceList from './pages/MobileRaceList'
import MobileRaceDetail from './pages/MobileRaceDetail'
import MobileMyRaces from './pages/MobileMyRaces'
import MobileDataMigration from './pages/MobileDataMigration'
import MobileRegisterPage from './pages/MobileRegisterPage'
import MobileLoginPage from './pages/MobileLoginPage'
import MobileProfile from './pages/MobileProfile'
import MobileSettings from './pages/MobileSettings'
import MobileChangePassword from './pages/MobileChangePassword'

// 占位页：M2/M3/P1 页面交付后，在文件顶部加一行 import 并替换对应 Route 的 element。
function MobileMyRaceDetailPlaceholder() {
  return (
    <section className="mobile-empty-state" role="status" aria-label="个人赛事详情">
      <h1>个人赛事详情</h1>
      <p>功能建设中…</p>
    </section>
  )
}

function MobileTrainingPlaceholder() {
  return (
    <section className="mobile-empty-state" role="status" aria-label="训练管理">
      <h1>训练管理</h1>
      <p>功能建设中…</p>
    </section>
  )
}

function MobileGearPlaceholder() {
  return (
    <section className="mobile-empty-state" role="status" aria-label="装备管理">
      <h1>装备管理</h1>
      <p>功能建设中…</p>
    </section>
  )
}

function MobileReleasesPlaceholder() {
  return (
    <section className="mobile-empty-state" role="status" aria-label="版本说明">
      <h1>版本说明</h1>
      <p>功能建设中…</p>
    </section>
  )
}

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
        <Route path="/my-races/:raceId" element={<MobileMyRaceDetailPlaceholder />} />
        <Route path="/training" element={<MobileTrainingPlaceholder />} />
        <Route path="/data-migration" element={<MobileDataMigration />} />
        <Route path="/races/:id" element={<MobileRaceDetail />} />
        <Route path="/gear" element={<MobileGearPlaceholder />} />
        <Route path="/gear/:id" element={<MobileGearPlaceholder />} />
        <Route path="/profile" element={<MobileProfile />} />
        <Route path="/settings" element={<MobileSettings />} />
        <Route path="/change-password" element={<MobileChangePassword />} />
        <Route path="/releases" element={<MobileReleasesPlaceholder />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
