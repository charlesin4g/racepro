import { createContext, useContext, useEffect, useState } from 'react'
import { request } from '../api'
import { emptyProfileDetails, avatarSrc, fetchProfileDetails, loadProfile, saveProfile, saveProfileDetails } from '../data/profile'
import { ROLES } from '../data/roles'
import { rememberLoginReturn } from '../data/loginReturn'

const STORAGE_KEY = 'race-assistant-subscriptions-v2'
const MY_RACES_KEY = 'race-assistant-my-races-v1'

const AppContext = createContext(null)

function loadSubscriptions() {
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY)
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {
    // sessionStorage 不可用时使用空列表
  }
  return []
}

function loadList(key) {
  try {
    const stored = window.localStorage.getItem(key)
    if (stored) {
      const parsed = JSON.parse(stored)
      if (Array.isArray(parsed)) return parsed
    }
  } catch {
    // localStorage 不可用时使用空列表
  }
  return []
}

function defaultReminderLabels(race) {
  if (!race) return ['报名截止', '状态变更', '抽签结果']
  return race.status === 'soon' || race.status === 'full'
    ? ['开放报名', '状态变更', '抽签结果']
    : ['报名截止', '状态变更', '抽签结果']
}

export function AppProvider({ children }) {
  const [subscriptions, setSubscriptions] = useState(loadSubscriptions)
  const [myRaces, setMyRaces] = useState(() => loadList(MY_RACES_KEY))
  const [session, setSession] = useState({ loading: true, username: null, role: null, setup: false, needsReset: false })
  const [profile, setProfile] = useState(() => ({ ...emptyProfileDetails(''), ...loadProfile(window.localStorage, null) }))
  const [loginOpen, setLoginOpen] = useState(false)
  const [theme, setThemeState] = useState(() => document.documentElement.dataset.theme === 'trail' ? 'trail' : 'classic')
  function setTheme(next) {
    const value = next === 'trail' ? 'trail' : 'classic'
    document.documentElement.dataset.theme = value
    setThemeState(value)
    try { window.localStorage.setItem('racepro-theme', value) } catch { /* storage may be unavailable */ }
  }
  useEffect(() => {
    function syncTheme(event) {
      if (event.key === 'racepro-theme' || event.key === null) {
        const value = event.newValue === 'trail' ? 'trail' : 'classic'
        document.documentElement.dataset.theme = value
        setThemeState(value)
      }
    }
    window.addEventListener('storage', syncTheme)
    return () => window.removeEventListener('storage', syncTheme)
  }, [])

  function localProfile(username) {
    return { ...emptyProfileDetails(username), ...loadProfile(window.localStorage, username) }
  }

  function mergeRemoteProfile(remote, username, previous) {
    return {
      ...emptyProfileDetails(username),
      ...previous,
      ...remote,
      nickname: remote.nickname || previous?.nickname || username,
      avatar: remote.avatar || avatarSrc(previous?.avatar || ''),
      avatarKey: remote.avatarKey || '',
    }
  }

  function applySession(data) {
    const username = data?.username || null
    const role = data?.role || null
    setSession({
      loading: false,
      username,
      role,
      setup: !!data?.setup,
      needsReset: !!data?.needsReset,
    })
    setProfile(localProfile(username))
    if (username) {
      fetchProfileDetails(username).then(
        (remote) => setProfile((prev) => mergeRemoteProfile(remote, username, prev)),
        () => {},
      )
    }
  }

  useEffect(() => {
    let active = true
    request('auth/session').then(
      (data) => { if (active) applySession(data) },
      () => {
        if (active) {
          setSession({ loading: false, username: null, role: null, setup: false, needsReset: false })
          setProfile(localProfile(null))
        }
      },
    )
    return () => { active = false }
  }, [])

  useEffect(() => {
    try {
      window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(subscriptions))
    } catch {
      // 忽略写入失败
    }
  }, [subscriptions])

  useEffect(() => {
    try {
      window.localStorage.setItem(MY_RACES_KEY, JSON.stringify(myRaces))
    } catch {
      // 忽略写入失败
    }
  }, [myRaces])

  const isLoggedIn = Boolean(session.username)
  const role = isLoggedIn ? session.role : null
  const isRunner = role === ROLES.RUNNER
  const isAdmin = role === ROLES.ADMIN
  const openLogin = () => { rememberLoginReturn(window.location); setLoginOpen(true) }
  const closeLogin = () => setLoginOpen(false)

  const login = async (username, password) => {
    const data = await request('auth/login', 'POST', { username, password })
    applySession(data)
    setLoginOpen(false)
    return data
  }

  const register = async ({ username, password, nickname, consent }) => {
    const data = await request('auth/register', 'POST', {
      username, password, nickname, consent,
    })
    applySession(data)
    setLoginOpen(false)
    return data
  }

  const logout = async () => {
    await request('auth/logout', 'POST', {})
    setSession((prev) => ({ ...prev, username: null, role: null, setup: false, needsReset: false }))
    setProfile(localProfile(null))
    setLoginOpen(false)
  }

  const updateProfile = async (next) => {
    const username = session.username
    if (!username) return false
    const saved = await saveProfileDetails(next)
    const merged = {
      ...emptyProfileDetails(username),
      ...profile,
      ...saved,
      nickname: saved.nickname || username,
      avatar: saved.avatar || '',
      avatarKey: saved.avatarKey || '',
    }
    saveProfile(window.localStorage, username, merged)
    setProfile(merged)
    return saved
  }

  const isSubscribed = (raceId) => subscriptions.some((s) => s.raceId === raceId)
  const isMyRace = (raceId) => myRaces.some((s) => s.raceId === raceId)

  const addMyRace = (race) => {
    const raceId = typeof race === 'string' ? race : race?.id
    if (!raceId) return
    setMyRaces((prev) => {
      if (prev.some((s) => s.raceId === raceId)) return prev
      const now = new Date()
      const addedAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      const snapshot = typeof race === 'string'
        ? {}
        : {
            name: race.name,
            date: race.date,
            location: race.location,
            region: race.region,
            status: race.status,
            type: race.type,
            deadline: race.deadline,
          }
      return [...prev, { raceId, addedAt, ...snapshot }]
    })
  }

  const setMyRaceGroups = (raceId, groups) => {
    setMyRaces((prev) => prev.map((item) =>
      item.raceId === raceId ? { ...item, selectedGroups: groups } : item,
    ))
  }

  const setMyRaceResult = (raceId, result) => {
    const next = myRaces.map((item) => item.raceId === raceId
      ? { ...item, result: { ...item.result, ...result } }
      : item)
    try {
      window.localStorage.setItem(MY_RACES_KEY, JSON.stringify(next))
      setMyRaces(next)
      return true
    } catch {
      return false
    }
  }

  const removeMyRace = (raceId) => {
    setMyRaces((prev) => prev.filter((s) => s.raceId !== raceId))
  }

  const toggleMyRace = (race) => {
    const raceId = typeof race === 'string' ? race : race?.id
    if (!raceId) return
    if (isMyRace(raceId)) removeMyRace(raceId)
    else addMyRace(race)
  }

  const addSubscription = (raceId) => {
    setSubscriptions((prev) => {
      if (prev.some((s) => s.raceId === raceId)) return prev
      const now = new Date()
      const subscribedAt = `${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
      return [
        ...prev,
        {
          raceId,
          subscribedAt,
          reminders: { deadline: true, status: true, draw: false },
          reminderLabels: defaultReminderLabels(),
        },
      ]
    })
  }

  const removeSubscription = (raceId) => {
    setSubscriptions((prev) => prev.filter((s) => s.raceId !== raceId))
  }

  const toggleSubscription = (raceId) => {
    if (isSubscribed(raceId)) removeSubscription(raceId)
    else addSubscription(raceId)
  }

  const toggleReminder = (raceId, key) => {
    setSubscriptions((prev) =>
      prev.map((s) =>
        s.raceId === raceId
          ? { ...s, reminders: { ...s.reminders, [key]: !s.reminders?.[key] } }
          : s,
      ),
    )
  }

  const value = {
    theme,
    setTheme,
    subscriptions,
    isSubscribed,
    addSubscription,
    removeSubscription,
    toggleSubscription,
    toggleReminder,
    myRaces,
    isMyRace,
    addMyRace,
    setMyRaceGroups,
    setMyRaceResult,
    removeMyRace,
    toggleMyRace,
    session,
    isLoggedIn,
    role,
    isRunner,
    isAdmin,
    profile,
    updateProfile,
    loginOpen,
    openLogin,
    closeLogin,
    login,
    register,
    logout,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}
