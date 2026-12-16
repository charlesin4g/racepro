import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import MobileLayout from './components/MobileLayout'
import RaceList from './pages/RaceList'
import MobileRaceList from './pages/MobileRaceList'
import RaceDetail from './pages/RaceDetail'
import NotFound from './pages/NotFound'

export default function App() {
  return (
    <Routes>
      <Route path="/m" element={<MobileLayout />}>
        <Route index element={<MobileRaceList />} />
        <Route path="races/:id" element={<RaceDetail basePath="/m" />} />
      </Route>
      <Route element={<Layout />}>
        <Route path="/" element={<RaceList />} />
        <Route path="/races/:id" element={<RaceDetail />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
