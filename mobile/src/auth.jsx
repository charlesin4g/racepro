import { createContext, useContext, useEffect, useState } from 'react'
import { request } from './api'
import { ROLES } from './roles'
import { validateRegistration } from './roles'

const THEME_KEY = 'racepro-theme'
const MobileAuthContext = createContext(null)

function readTheme() {
  try { return localStorage.getItem(THEME_KEY) === 'trail' ? 'trail' : 'classic' } catch { return 'classic' }
}

export function MobileAuthProvider({ children }) {
  const [session, setSession] = useState({ loading: true, username: null, role: null, setup: false, needsReset: false })
  const [theme, setThemeState] = useState(readTheme)

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    try { localStorage.setItem(THEME_KEY, theme) } catch { /* storage may be unavailable */ }
  }, [theme])

  useEffect(() => {
    function sync(event) {
      if (event.key === THEME_KEY || event.key === null) setThemeState(readTheme())
    }
    window.addEventListener('storage', sync)
    return () => window.removeEventListener('storage', sync)
  }, [])

  async function refresh() {
    try {
      const data = await request('auth/session')
      setSession({
        loading: false,
        username: data.username || null,
        role: data.role || null,
        setup: !!data.setup,
        needsReset: !!data.needsReset,
      })
    } catch {
      setSession({ loading: false, username: null, role: null, setup: false, needsReset: false })
    }
  }

  useEffect(() => { refresh() }, [])

  function setTheme(next) { setThemeState(next === 'trail' ? 'trail' : 'classic') }

  async function login(username, password) {
    const data = await request('auth/login', { method: 'POST', data: { username, password } })
    setSession({
      loading: false,
      username: data.username || null,
      role: data.role || null,
      setup: false,
      needsReset: false,
    })
    return data
  }

  async function register(values) {
    const errors = validateRegistration(values)
    if (Object.keys(errors).length) {
      const first = Object.values(errors)[0]
      throw Error(first)
    }
    const data = await request('auth/register', {
      method: 'POST',
      data: {
        username: values.username.trim(),
        password: values.password,
        nickname: values.nickname.trim() || undefined,
        consent: true,
      },
    })
    setSession({
      loading: false,
      username: data.username || null,
      role: data.role || null,
      setup: false,
      needsReset: false,
    })
    return data
  }

  async function logout() {
    await request('auth/logout', { method: 'POST', data: {} })
    setSession({ loading: false, username: null, role: null, setup: false, needsReset: false })
  }

  const isLoggedIn = Boolean(session.username)
  const role = isLoggedIn ? session.role : null
  return (
    <MobileAuthContext.Provider value={{
      session, theme, setTheme, isLoggedIn, role,
      isRunner: role === ROLES.RUNNER,
      isAdmin: role === ROLES.ADMIN,
      refresh, login, register, logout,
    }}>
      {children}
    </MobileAuthContext.Provider>
  )
}

export function useMobileAuth() {
  const ctx = useContext(MobileAuthContext)
  if (!ctx) throw Error('useMobileAuth 必须在 MobileAuthProvider 内使用')
  return ctx
}
