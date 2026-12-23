import { createContext, useContext, useEffect, useState } from 'react'
import { request } from '../api'
import { avatarSrc, fetchProfile, loadProfile, saveProfile, saveServerProfile } from '../data/profile'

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
  const [session, setSession] = useState({ loading: true, username: null, setup: false, needsReset: false })
  const [profile, setProfile] = useState(() => loadProfile(window.localStorage, null))
  const [loginOpen, setLoginOpen] = useState(false)
  const [profileOpen, setProfileOpen] = useState(false)

  useEffect(() => {
    let active = true
    request('auth/session').then(
      (data) => {
        if (active) {
          const username = data.username || null
          setSession({ loading: false, username, setup: !!data.setup, needsReset: !!data.needsReset })
          setProfile(loadProfile(window.localStorage, username))
          if (username) {
            fetchProfile().then(
              (remote) => setProfile((prev) => ({
                nickname: remote.nickname || prev.nickname || username,
                avatar: remote.avatar || avatarSrc(prev.avatar),
                avatarKey: remote.avatarKey || '',
              })),
              () => {},
            )
          }
        }
      },
      () => {
        if (active) {
          setSession({ loading: false, username: null, setup: false, needsReset: false })
          setProfile(loadProfile(window.localStorage, null))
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
  const openLogin = () => setLoginOpen(true)
  const closeLogin = () => setLoginOpen(false)

  const login = async (username, password) => {
    const data = await request('auth/login', 'POST', { username, password })
    const nextUsername = data.username || null
    setSession({ loading: false, username: nextUsername, setup: false, needsReset: false })
    setProfile(loadProfile(window.localStorage, nextUsername))
    if (nextUsername) {
      fetchProfile().then(
        (remote) => setProfile((prev) => ({
          nickname: remote.nickname || prev.nickname || nextUsername,
          avatar: remote.avatar || avatarSrc(prev.avatar),
          avatarKey: remote.avatarKey || '',
        })),
        () => {},
      )
    }
    setLoginOpen(false)
    return data
  }

  const logout = async () => {
    await request('auth/logout', 'POST', {})
    setSession((prev) => ({ ...prev, username: null }))
    setProfile(loadProfile(window.localStorage, null))
    setProfileOpen(false)
    setLoginOpen(false)
  }

  const openProfile = () => setProfileOpen(true)
  const closeProfile = () => setProfileOpen(false)

  const updateProfile = async (next) => {
    const username = session.username
    if (!username) return false
    const key = next.avatarKey !== undefined ? next.avatarKey : (profile.avatarKey || '')
    const saved = await saveServerProfile({ nickname: next.nickname, avatarKey: key })
    const merged = { nickname: saved.nickname, avatar: saved.avatar, avatarKey: saved.avatarKey }
    saveProfile(window.localStorage, username, merged)
    setProfile(merged)
    return true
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
    profile,
    updateProfile,
    profileOpen,
    openProfile,
    closeProfile,
    loginOpen,
    openLogin,
    closeLogin,
    login,
    logout,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}
