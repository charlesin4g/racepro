import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { request } from '../api'
import { emptyProfileDetails, avatarSrc, fetchProfileDetails, loadProfile, saveProfile, saveProfileDetails } from '../data/profile'
import { ROLES } from '../data/roles'
import { rememberLoginReturn } from '../data/loginReturn'
import {
  MY_RACES_LOCAL_KEY,
  addMyRace as addMyRaceRequest,
  deleteMyRace as deleteMyRaceRequest,
  getMyRaceMigrationStatus,
  listMyRaces as listMyRacesRequest,
  myRacesErrorMessage,
  normalizeMigrationStatus,
  normalizeMyRaceRecord,
  normalizeSelectedGroups,
  readLocalLegacyRaces,
  updateMyRaceGroups as updateMyRaceGroupsRequest,
} from '../data/myRaces'

const STORAGE_KEY = 'race-assistant-subscriptions-v2'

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

function defaultReminderLabels(race) {
  if (!race) return ['报名截止', '状态变更', '抽签结果']
  return race.status === 'soon' || race.status === 'full'
    ? ['开放报名', '状态变更', '抽签结果']
    : ['报名截止', '状态变更', '抽签结果']
}

export function AppProvider({ children }) {
  const [subscriptions, setSubscriptions] = useState(loadSubscriptions)
  // 阶段 01：个人赛事已服务端化，登录后从 /api/v1/me/races 读取；未登录时为空列表。
  // 浏览器旧键 race-assistant-my-races-v1 仅用于迁移检测，不再写入。
  const [myRaces, setMyRaces] = useState([])
  const [myRacesLoading, setMyRacesLoading] = useState(false)
  const [myRacesError, setMyRacesError] = useState('')
  const [myRacesActionError, setMyRacesActionError] = useState('')
  const [migrationStatus, setMigrationStatus] = useState(null)
  const [localLegacyRaces, setLocalLegacyRaces] = useState(() => (
    typeof window !== 'undefined' ? readLocalLegacyRaces(window.localStorage) : []
  ))
  const myRacesRef = useRef([])
  const myRacesEpochRef = useRef(0)
  const groupRequestSeqRef = useRef(new Map())
  const pendingAddsRef = useRef(new Set())
  const mountedRef = useRef(true)
  const [session, setSession] = useState({ loading: true, username: null, role: null, setup: false, needsReset: false, mustChangePassword: false })
  const [profile, setProfile] = useState(() => ({ ...emptyProfileDetails(''), ...loadProfile(window.localStorage, null) }))
  const [loginOpen, setLoginOpen] = useState(false)
  // 改密成功后的提示：后端已清会话，前端在未登录状态下也要能显示。
  const [passwordNotice, setPasswordNotice] = useState('')
  const [registerTransition, setRegisterTransition] = useState(false)
  const clearRegisterTransition = useCallback(() => setRegisterTransition(false), [])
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

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  // 同步更新列表与 ref，供异步写入捕获当前快照（乐观更新与失败回滚）。
  const setRaces = useCallback((updater) => {
    const previous = myRacesRef.current
    const next = typeof updater === 'function' ? updater(previous) : updater
    const list = Array.isArray(next) ? next : []
    myRacesRef.current = list
    setMyRaces(list)
  }, [])

  const refreshLocalLegacyRaces = useCallback(() => {
    const items = typeof window !== 'undefined' ? readLocalLegacyRaces(window.localStorage) : []
    setLocalLegacyRaces(items)
    return items
  }, [])

  useEffect(() => {
    function onStorage(event) {
      if (event.key === null || event.key === MY_RACES_LOCAL_KEY) refreshLocalLegacyRaces()
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [refreshLocalLegacyRaces])

  // 账号切换或退出时立即清空上一账号的个人赛事，避免旧数据短暂停留或串号。
  function resetMyRacesState() {
    myRacesEpochRef.current += 1
    groupRequestSeqRef.current = new Map()
    pendingAddsRef.current = new Set()
    setRaces([])
    setMyRacesLoading(false)
    setMyRacesError('')
    setMyRacesActionError('')
    setMigrationStatus(null)
  }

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
    if (username !== (session.username || null)) resetMyRacesState()
    setSession({
      loading: false,
      username,
      role,
      setup: !!data?.setup,
      needsReset: !!data?.needsReset,
      // B：管理员重置密码后的强制改密标记；缺省视为 false。
      mustChangePassword: data?.mustChangePassword === true,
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
          setSession({ loading: false, username: null, role: null, setup: false, needsReset: false, mustChangePassword: false })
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

  const isLoggedIn = Boolean(session.username)
  const role = isLoggedIn ? session.role : null
  const isRunner = role === ROLES.RUNNER
  const isAdmin = role === ROLES.ADMIN
  const accountName = isLoggedIn ? session.username : null

  // 登录后加载服务端个人赛事与迁移完成标记；按账号清理，旧账号的在途响应不会落地。
  useEffect(() => {
    const epoch = myRacesEpochRef.current + 1
    myRacesEpochRef.current = epoch
    groupRequestSeqRef.current = new Map()
    pendingAddsRef.current = new Set()
    setMyRacesActionError('')
    setRaces([])
    if (!accountName) {
      setMyRacesLoading(false)
      setMyRacesError('')
      setMigrationStatus(null)
      return undefined
    }
    let active = true
    setMyRacesLoading(true)
    setMyRacesError('')
    setMigrationStatus(null)
    listMyRacesRequest().then(
      (list) => {
        if (!active || myRacesEpochRef.current !== epoch) return
        const items = (Array.isArray(list) ? list : []).map(normalizeMyRaceRecord).filter(Boolean)
        setRaces(items)
        setMyRacesError('')
      },
      (error) => {
        if (!active || myRacesEpochRef.current !== epoch) return
        setMyRacesError(myRacesErrorMessage(error, '我的赛事加载失败，请稍后重试。'))
      },
    ).finally(() => {
      if (active && myRacesEpochRef.current === epoch && mountedRef.current) setMyRacesLoading(false)
    })
    getMyRaceMigrationStatus().then(
      (status) => {
        if (!active || myRacesEpochRef.current !== epoch) return
        setMigrationStatus(normalizeMigrationStatus(status))
      },
      () => {},
    )
    return () => { active = false }
  }, [accountName, setRaces])

  const reloadMyRaces = useCallback(async () => {
    if (!isLoggedIn) return { ok: false, items: [], error: '' }
    const epoch = myRacesEpochRef.current
    setMyRacesLoading(true)
    setMyRacesError('')
    try {
      const list = await listMyRacesRequest()
      if (myRacesEpochRef.current !== epoch) return { ok: false, items: [], error: '' }
      const items = (Array.isArray(list) ? list : []).map(normalizeMyRaceRecord).filter(Boolean)
      setRaces(items)
      setMyRacesError('')
      return { ok: true, items, error: '' }
    } catch (error) {
      if (myRacesEpochRef.current !== epoch) return { ok: false, items: [], error: '' }
      const message = myRacesErrorMessage(error, '我的赛事加载失败，请稍后重试。')
      // 加载失败不清空已有列表，只暴露错误供页面提示与重试。
      setMyRacesError(message)
      return { ok: false, items: [], error: message }
    } finally {
      if (myRacesEpochRef.current === epoch && mountedRef.current) setMyRacesLoading(false)
    }
  }, [isLoggedIn, setRaces])

  const refreshMigrationStatus = useCallback(async () => {
    if (!isLoggedIn) {
      setMigrationStatus(null)
      return null
    }
    const epoch = myRacesEpochRef.current
    try {
      const status = await getMyRaceMigrationStatus()
      if (myRacesEpochRef.current !== epoch) return null
      const normalized = normalizeMigrationStatus(status)
      setMigrationStatus(normalized)
      return normalized
    } catch {
      return null
    }
  }, [isLoggedIn])

  const openLogin = () => { rememberLoginReturn(window.location); setLoginOpen(true) }
  const closeLogin = () => setLoginOpen(false)

  const login = async (username, password) => {
    const data = await request('auth/login', 'POST', { username, password })
    applySession(data)
    setPasswordNotice('')
    setLoginOpen(false)
    return data
  }

  const register = async ({ username, password, nickname, consent }) => {
    const data = await request('auth/register', 'POST', {
      username, password, nickname, consent,
    })
    // 保留注册页直到成功提示展示并跳转，避免 GuestOnly 立即换成“已登录”。
    setRegisterTransition(true)
    applySession(data)
    setLoginOpen(false)
    return data
  }

  const logout = async () => {
    await request('auth/logout', 'POST', {})
    resetMyRacesState()
    setSession((prev) => ({ ...prev, username: null, role: null, setup: false, needsReset: false, mustChangePassword: false }))
    setLoginOpen(false)
    setProfile(localProfile(null))
    setLoginOpen(false)
  }

  // 修改密码成功后：后端已删除全部会话并清 cookie，这里同步清理前端登录态并留下提示。
  const finishPasswordChange = useCallback(() => {
    resetMyRacesState()
    setSession({ loading: false, username: null, role: null, setup: false, needsReset: false, mustChangePassword: false })
    setProfile(localProfile(null))
    setPasswordNotice('密码已修改，请使用新密码重新登录。')
    setLoginOpen(false)
  }, [])

  const clearSession = useCallback(() => {
    resetMyRacesState()
    setSession({ loading: false, username: null, role: null, setup: false, needsReset: false, mustChangePassword: false })
    setProfile(localProfile(null))
    setLoginOpen(false)
  }, [])

  const clearPasswordNotice = useCallback(() => setPasswordNotice(''), [])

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

  const addMyRace = useCallback(async (race) => {
    const raceId = typeof race === 'string' ? race : race?.id
    if (!raceId) return { ok: false, error: '缺少赛事 ID。' }
    if (!isLoggedIn) return { ok: false, error: '请先登录。', needLogin: true }
    if (myRacesRef.current.some((item) => item.raceId === raceId)) return { ok: true }
    if (pendingAddsRef.current.has(raceId)) return { ok: true }
    const epoch = myRacesEpochRef.current
    pendingAddsRef.current.add(raceId)
    const now = new Date()
    const addedAt = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    const snapshot = typeof race === 'string' || !race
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
    const optimistic = { raceId, addedAt, selectedGroups: [], updatedAt: '', ...snapshot }
    setRaces((prev) => (prev.some((item) => item.raceId === raceId) ? prev : [...prev, optimistic]))
    try {
      const saved = await addMyRaceRequest({ raceId, selectedGroups: [] })
      if (myRacesEpochRef.current !== epoch) return { ok: true }
      const record = normalizeMyRaceRecord(saved)
      setRaces((prev) => prev.map((item) => (
        item.raceId === raceId && record ? { ...item, ...record } : item
      )))
      setMyRacesActionError('')
      return { ok: true, item: record }
    } catch (error) {
      const message = myRacesErrorMessage(error, '加入我的赛事失败，请稍后重试。')
      if (myRacesEpochRef.current === epoch) {
        // 回滚乐观新增，保留其他已有赛事。
        setRaces((prev) => prev.filter((item) => item.raceId !== raceId))
        setMyRacesActionError(message)
      }
      return { ok: false, error: message }
    } finally {
      pendingAddsRef.current.delete(raceId)
    }
  }, [isLoggedIn, setRaces])

  const setMyRaceGroups = useCallback(async (raceId, groups) => {
    if (!raceId) return { ok: false, error: '缺少赛事 ID。' }
    if (!isLoggedIn) return { ok: false, error: '请先登录。', needLogin: true }
    const epoch = myRacesEpochRef.current
    const found = myRacesRef.current.find((item) => item.raceId === raceId)
    if (!found) return { ok: false, error: '未找到该赛事，请刷新我的赛事后重试。' }
    const previousGroups = Array.isArray(found.selectedGroups) ? [...found.selectedGroups] : []
    const nextGroups = normalizeSelectedGroups(groups)
    setRaces((prev) => prev.map((item) => (
      item.raceId === raceId ? { ...item, selectedGroups: nextGroups } : item
    )))
    const seq = (groupRequestSeqRef.current.get(raceId) || 0) + 1
    groupRequestSeqRef.current.set(raceId, seq)
    try {
      const saved = await updateMyRaceGroupsRequest(raceId, nextGroups)
      if (myRacesEpochRef.current !== epoch) return { ok: true }
      if (groupRequestSeqRef.current.get(raceId) !== seq) return { ok: true, superseded: true }
      const record = normalizeMyRaceRecord(saved)
      setRaces((prev) => prev.map((item) => {
        if (item.raceId !== raceId) return item
        return record ? { ...item, ...record } : { ...item, selectedGroups: nextGroups }
      }))
      setMyRacesActionError('')
      return { ok: true }
    } catch (error) {
      // 账号已切换或已有更新的组别请求：旧请求失败不覆盖新状态，也不向调用方报错。
      if (myRacesEpochRef.current !== epoch || groupRequestSeqRef.current.get(raceId) !== seq) {
        return { ok: true, superseded: true }
      }
      const message = myRacesErrorMessage(error, '组别保存失败，请稍后重试。')
      // 失败回滚到服务端上次保存的组别，不改动列表其他项。
      setRaces((prev) => prev.map((item) => (
        item.raceId === raceId ? { ...item, selectedGroups: previousGroups } : item
      )))
      setMyRacesActionError(message)
      return { ok: false, error: message }
    }
  }, [isLoggedIn, setRaces])

  const removeMyRace = useCallback(async (raceId) => {
    if (!raceId) return { ok: false, error: '缺少赛事 ID。' }
    if (!isLoggedIn) return { ok: false, error: '请先登录。', needLogin: true }
    const epoch = myRacesEpochRef.current
    const current = myRacesRef.current
    const index = current.findIndex((item) => item.raceId === raceId)
    if (index < 0) return { ok: true }
    const previous = current[index]
    setRaces((prev) => prev.filter((item) => item.raceId !== raceId))
    try {
      await deleteMyRaceRequest(raceId)
      if (myRacesEpochRef.current === epoch) setMyRacesActionError('')
      return { ok: true }
    } catch (error) {
      // 404 表示服务端已无该记录，与目标状态一致，不恢复列表项。
      if (error?.status === 404) {
        if (myRacesEpochRef.current === epoch) setMyRacesActionError('')
        return { ok: true }
      }
      const message = myRacesErrorMessage(error, '移出我的赛事失败，请稍后重试。')
      if (myRacesEpochRef.current === epoch) {
        setRaces((prev) => {
          if (prev.some((item) => item.raceId === raceId)) return prev
          const next = [...prev]
          next.splice(Math.min(Math.max(index, 0), next.length), 0, previous)
          return next
        })
        setMyRacesActionError(message)
      }
      return { ok: false, error: message }
    }
  }, [isLoggedIn, setRaces])

  const toggleMyRace = useCallback((race) => {
    const raceId = typeof race === 'string' ? race : race?.id
    if (!raceId) return Promise.resolve({ ok: false, error: '缺少赛事 ID。' })
    if (myRacesRef.current.some((item) => item.raceId === raceId)) return removeMyRace(raceId)
    return addMyRace(race)
  }, [addMyRace, removeMyRace])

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
    myRacesLoading,
    myRacesError,
    myRacesActionError,
    reloadMyRaces,
    migrationStatus,
    refreshMigrationStatus,
    localLegacyRaces,
    localLegacyCount: localLegacyRaces.length,
    hasLocalLegacyRaces: localLegacyRaces.length > 0,
    refreshLocalLegacyRaces,
    isMyRace,
    addMyRace,
    setMyRaceGroups,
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
    passwordNotice,
    clearPasswordNotice,
    finishPasswordChange,
    clearSession,
    login,
    register,
    registerTransition,
    clearRegisterTransition,
    logout,
  }

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>
}

export function useApp() {
  const ctx = useContext(AppContext)
  if (!ctx) throw new Error('useApp 必须在 AppProvider 内使用')
  return ctx
}
