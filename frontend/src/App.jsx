import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import Layout from './components/Layout'
import RaceList from './pages/RaceList'
import MyRaces from './pages/MyRaces'
import RaceDetail from './pages/RaceDetail'
import NotFound from './pages/NotFound'

function Root() {
  const { hash } = useLocation()
  return hash === '#my-races' ? <MyRaces /> : <RaceList />
}

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Root />} />
        <Route path="/my-races" element={<Navigate to="/#my-races" replace />} />
        <Route path="/races/:id" element={<RaceDetail />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
