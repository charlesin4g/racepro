import { createContext, useContext, useEffect, useState } from 'react'
import { request } from './api'
import { ROLES } from './roles'
import { validateRegistration } from './roles'

const MobileAuthContext = createContext(null)

const LOGGED_OUT_SESSION = {
  loading: false,
  username: null,
  role: null,
  setup: false,
  needsReset: false,
  mustChangePassword: false,
}

export function MobileAuthProvider({ children }) {
  const [session, setSession] = useState({
    loading: true,
    username: null,
    role: null,
    setup: false,
    needsReset: false,
    mustChangePassword: false,
  })
  // 全站固定使用山野日历主题，不再提供切换。
  const theme = 'trail'

  useEffect(() => {
    document.documentElement.dataset.theme = 'trail'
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
        mustChangePassword: data.mustChangePassword === true,
      })
    } catch {
      setSession({ ...LOGGED_OUT_SESSION })
    }
  }

  useEffect(() => { refresh() }, [])

  function setTheme() {}

  async function login(username, password) {
    try {
      const data = await request('auth/login', { method: 'POST', data: { username, password } })
      setSession({
        loading: false,
        username: data.username || null,
        role: data.role || null,
        setup: false,
        needsReset: false,
        mustChangePassword: data.mustChangePassword === true,
      })
      return data
    } catch (error) {
      // 兼容旧版/网关在登录直接返回 403 must_change_password 的契约：标记强制改密并抛出带 code 的错误。
      if (error?.status === 403 && error?.code === 'must_change_password') {
        setSession({
          loading: false,
          username: username || null,
          role: null,
          setup: false,
          needsReset: false,
          mustChangePassword: true,
        })
      }
      throw error
    }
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
      mustChangePassword: data.mustChangePassword === true,
    })
    return data
  }

  async function logout() {
    try {
      await request('auth/logout', { method: 'POST', data: {} })
    } finally {
      // 即使网络失败也清理本地登录态，避免用户卡在已登录界面。
      setSession({ ...LOGGED_OUT_SESSION })
    }
  }

  // 修改密码：POST auth/password 成功后后端会删除全部会话并清除 Cookie，
  // 因此用当前账号 + 新密码自动重新登录；自动登录失败则退回未登录态（由页面引导去 /login）。
  async function changePassword(currentPassword, newPassword) {
    await request('auth/password', {
      method: 'POST',
      data: { currentPassword, newPassword },
    })
    const username = session.username
    if (username) {
      try {
        await login(username, newPassword)
        return { reloggedIn: true }
      } catch {
        // 落入下方未登录兜底
      }
    }
    setSession({ ...LOGGED_OUT_SESSION })
    return { reloggedIn: false }
  }

  const isLoggedIn = Boolean(session.username)
  const role = isLoggedIn ? session.role : null
  return (
    <MobileAuthContext.Provider value={{
      session, theme, setTheme, isLoggedIn, role,
      isRunner: role === ROLES.RUNNER,
      isAdmin: role === ROLES.ADMIN,
      refresh, login, register, logout, changePassword,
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
