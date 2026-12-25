import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import '../src/styles.css'
import '../src/glass.css'
import '../src/theme.css'
import AdminApp from '../src/admin/AdminApp'

// The public account menu can change the palette while this tab is open.
window.addEventListener('storage', (event) => {
  if (event.key === 'racepro-theme' || event.key === null)
    document.documentElement.dataset.theme = event.newValue === 'trail' ? 'trail' : 'classic'
})

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/admin/*" element={<AdminApp />} />
    </Routes>
  </BrowserRouter>,
)
