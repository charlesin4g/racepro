import { useEffect, useRef } from 'react'
import { Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import MobileLayout from './components/MobileLayout'
import MobileRaceList from './pages/MobileRaceList'
import MobileRaceDetail from './pages/MobileRaceDetail'
import MobileMyRaces from './pages/MobileMyRaces'
import MobileRegisterPage from './pages/MobileRegisterPage'
import MobileLoginPage from './pages/MobileLoginPage'
import { useMobileAuth } from './auth'
import { ROLES } from './roles'
import { useDocumentTitle } from './useDocumentTitle'

function RunnerOnly({ children }) {
  const { session, isLoggedIn, role } = useMobileAuth()
  const navigate = useNavigate()
  useDocumentTitle('我的赛事')
  if (session.loading)
    return (
      <section className="mobile-empty-state" role="status">
        <h1 className="mobile-sr-only">我的赛事</h1>
        正在检查登录状态…
      </section>
    )
  if (!isLoggedIn || (role !== ROLES.RUNNER && role !== ROLES.ADMIN)) {
    return (
      <section className="mobile-empty-state" role="alert">
        <h1>{isLoggedIn ? '角色不符' : '请先登录'}</h1>
        <p>{isLoggedIn ? '管理员账号不能使用我的赛事，请用跑者账号登录。' : '登录后才能查看「我的赛事」。'}</p>
        <div className="mobile-auth-foot">
          {!isLoggedIn && <button type="button" className="mobile-retry-btn" onClick={() => navigate('/login')}>登录</button>}
          <button type="button" className="mobile-retry-btn" onClick={() => navigate('/register')}>注册跑者账号</button>
        </div>
      </section>
    )
  }
  return children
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
        <Route path="/my-races" element={<RunnerOnly><MobileMyRaces /></RunnerOnly>} />
        <Route path="/races/:id" element={<MobileRaceDetail />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
