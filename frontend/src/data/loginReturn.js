export const LOGIN_RETURN_KEY = 'race-assistant-login-return-v1'

/** Remember the current page when login opens; return there after success (never jump into the separate admin bundle via SPA navigation). */
export function rememberLoginReturn(location) {
  if (!location) return '/'
  const raw = `${location.pathname || '/'}${location.search || ''}${location.hash || ''}`
  const target = location.pathname === '/' && location.hash === '#register' ? '/' : raw
  try { window.sessionStorage.setItem(LOGIN_RETURN_KEY, target) } catch { /* storage unavailable */ }
  return target
}

export function takeLoginReturn() {
  let target = '/'
  try {
    target = window.sessionStorage.getItem(LOGIN_RETURN_KEY) || '/'
    window.sessionStorage.removeItem(LOGIN_RETURN_KEY)
  } catch { /* storage unavailable */ }
  return /^\/(?!\/)/.test(target) && target !== '/#register' ? target : '/'
}
