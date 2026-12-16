import { Route, Routes } from 'react-router-dom'
import Layout from './components/Layout'
import RaceList from './pages/RaceList'
import RaceDetail from './pages/RaceDetail'
import NotFound from './pages/NotFound'

export default function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<RaceList />} />
        <Route path="/races/:id" element={<RaceDetail />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  )
}
