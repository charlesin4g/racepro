import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './mobile.css'
import App from './App'
import { MobileAuthProvider } from './auth'

// Web deployments live under /m/; the Capacitor bundle keeps the default root.
// Keep the trailing slash so reloads of /m/?... are served by the static host.
const base = import.meta.env.BASE_URL
const basename = base === '/' ? undefined : base

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter basename={basename}>
      <MobileAuthProvider>
        <App />
      </MobileAuthProvider>
    </BrowserRouter>
  </StrictMode>,
)
