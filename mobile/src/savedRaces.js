import { useSyncExternalStore } from 'react'

const STORAGE_KEY = 'racepro:my-races:v1'
const MAX_SAVED = 200
const EMPTY = []

let cache = null
const listeners = new Set()

function compactRace(race) {
  if (!race?.id) return null
  return {
    id: race.id,
    name: race.name || '未命名赛事',
    type: race.type === 'marathon' ? 'marathon' : 'trail',
    date: race.date || '',
    location: race.location || '',
    status: race.status || 'soon',
    groups: (race.groups || []).map((group) => ({
      code: group.code,
      name: group.name,
      status: group.status,
      distance: group.distance,
      actualDistance: group.actualDistance,
      elevation: group.elevation,
      cutoff: group.cutoff,
      fee: group.fee,
    })),
  }
}

function normalize(value) {
  if (!Array.isArray(value)) return EMPTY
  const seen = new Set()
  const races = []
  for (const item of value) {
    if (!item || typeof item.id !== 'string' || seen.has(item.id)) continue
    seen.add(item.id)
    races.push(item)
  }
  return races.length ? races : EMPTY
}

function read() {
  if (cache) return cache
  if (typeof window === 'undefined') return EMPTY
  try {
    cache = normalize(JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]'))
  } catch {
    cache = EMPTY
  }
  return cache
}

function write(next) {
  cache = next
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      // Storage can be unavailable (private mode / quota); keep the in-memory copy.
    }
  }
  for (const listener of listeners) listener()
}

function subscribe(listener) {
  listeners.add(listener)
  if (typeof window === 'undefined') return () => listeners.delete(listener)
  const onStorage = (event) => {
    if (event.key !== STORAGE_KEY) return
    cache = null
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

const snapshot = () => read()

export function useSavedRaces() {
  return useSyncExternalStore(subscribe, snapshot, snapshot)
}

export function useIsRaceSaved(id) {
  const saved = useSyncExternalStore(subscribe, snapshot, snapshot)
  return saved.some((race) => race.id === id)
}

// 迁移清理本地旧键后，让内存缓存与订阅方重新读取存储（未登录收藏路径）。
export function refreshSavedRaces() {
  cache = null
  for (const listener of listeners) listener()
}

export function toggleSavedRace(race) {
  const current = read()
  if (current.some((item) => item.id === race?.id)) {
    write(current.filter((item) => item.id !== race.id))
    return false
  }
  const compact = compactRace(race)
  if (!compact) return false
  write([compact, ...current].slice(0, MAX_SAVED))
  return true
}
