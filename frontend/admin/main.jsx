import { createRoot } from 'react-dom/client'
import { BrowserRouter, Routes, Route } from 'react-router-dom'
import '../src/styles.css'
import '../src/glass.css'
import '../src/theme.css'
import AdminApp from '../src/admin/AdminApp'

// 全站固定使用山野日历主题（admin/index.html 已在首屏设置 data-theme）。
document.documentElement.dataset.theme = 'trail'

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <Routes>
      <Route path="/admin/*" element={<AdminApp />} />
    </Routes>
  </BrowserRouter>,
)
