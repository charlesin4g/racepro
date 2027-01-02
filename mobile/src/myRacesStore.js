import { useSyncExternalStore } from 'react'
import { request } from './api'
import {
  MY_RACES_APPLY_API,
  MY_RACES_API,
  MY_RACES_DRY_RUN_API,
  MY_RACES_MIGRATION_STATUS_API,
  myRacePath,
  normalizeGroups,
  normalizeMigrationStatus,
  normalizeServerList,
  normalizeServerRecord,
  sameGroups,
  toggleGroupSelection,
} from './myRaces'

// 服务端个人赛事接口封装（归属只取会话，不传 userId）。
export function fetchMyRaces() {
  return request(MY_RACES_API).then(normalizeServerList)
}

export function createMyRace(raceId, selectedGroups = []) {
  return request(MY_RACES_API, { method: 'POST', data: { raceId, selectedGroups } })
}

export function updateMyRace(raceId, selectedGroups) {
  return request(myRacePath(raceId), { method: 'PUT', data: { selectedGroups } })
}

export function deleteMyRace(raceId) {
  return request(myRacePath(raceId), { method: 'DELETE' })
}

export function fetchMigrationStatus() {
  return request(MY_RACES_MIGRATION_STATUS_API).then(normalizeMigrationStatus)
}

export function runMigrationDryRun(items) {
  return request(MY_RACES_DRY_RUN_API, { method: 'POST', data: { items } })
}

export function runMigrationApply(items) {
  return request(MY_RACES_APPLY_API, { method: 'POST', data: { items } })
}

function emptyState(username = null) {
  return {
    username,
    items: [],
    details: {},
    loading: false,
    loaded: false,
    loadError: '',
    pending: {},
    notice: null,
    migrationStatus: null,
    migrationLoading: false,
    migrationError: '',
  }
}

let state = emptyState()
let generation = 0
let syncedUsername = null
let noticeSeq = 0
const listeners = new Set()

function emit() {
  for (const listener of listeners) listener()
}

function setState(patch) {
  state = { ...state, ...patch }
  emit()
}

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

const getSnapshot = () => state

export function useMyRacesState() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}

function withoutPending(pending, raceId) {
  if (!pending[raceId]) return pending
  const next = { ...pending }
  delete next[raceId]
  return next
}

function makeNotice(kind, message) {
  noticeSeq += 1
  return { id: noticeSeq, kind, message }
}

export function dismissNotice(id) {
  if (!state.notice) return
  if (id !== undefined && state.notice.id !== id) return
  setState({ notice: null })
}

export function operationError(action, error, { rollback = false } = {}) {
  if (error?.status === 401) return `${action}失败，未同步：登录已失效，请重新登录。`
  const detail = typeof error?.message === 'string' && error.message
    ? error.message
    : '请检查网络后重试。'
  return rollback ? `${action}失败，已恢复到修改前的状态：${detail}` : `${action}失败，未同步：${detail}`
}

function describeLoadError(error, fallback) {
  if (error?.status === 401) return '登录已失效，请重新登录。'
  return error?.message || fallback
}

async function loadList(username, gen) {
  try {
    const items = await fetchMyRaces()
    if (gen !== generation) return []
    setState({ items, loading: false, loaded: true, loadError: '' })
    for (const item of items) ensureRaceDetail(item.raceId, gen)
    return items
  } catch (error) {
    if (gen !== generation) return []
    // 失败不清空已有列表，只记录错误供页面展示与重试。
    setState({
      loading: false,
      loaded: true,
      loadError: describeLoadError(error, '个人赛事加载失败，请稍后重试。'),
    })
    return state.items
  }
}

async function loadMigration(username, gen) {
  try {
    const status = await fetchMigrationStatus()
    if (gen !== generation) return status
    setState({ migrationStatus: status, migrationLoading: false, migrationError: '' })
    return status
  } catch (error) {
    if (gen !== generation) return null
    setState({
      migrationLoading: false,
      migrationError: describeLoadError(error, '迁移状态加载失败，请稍后重试。'),
    })
    return null
  }
}

// 由布局组件在登录态变化时调用；同一账号只初始化一次。
export function syncSession(username) {
  const nextUsername = username || null
  if (nextUsername === syncedUsername) return
  syncedUsername = nextUsername
  generation += 1
  const gen = generation
  state = {
    ...emptyState(nextUsername),
    loading: Boolean(nextUsername),
    migrationLoading: Boolean(nextUsername),
  }
  emit()
  if (!nextUsername) return
  loadList(nextUsername, gen)
  loadMigration(nextUsername, gen)
}

export function reloadMyRaces() {
  const username = state.username
  if (!username) return Promise.resolve([])
  const gen = generation
  setState({ loading: true, loadError: '' })
  return loadList(username, gen)
}

export function reloadMigrationStatus() {
  const username = state.username
  if (!username) return Promise.resolve(null)
  const gen = generation
  setState({ migrationLoading: true, migrationError: '' })
  return loadMigration(username, gen)
}

// 用 /api/v1/races/:id 补全赛事展示信息；失败时保留降级状态（由页面渲染降级卡片）。
export function ensureRaceDetail(raceId, gen = generation) {
  if (!raceId || state.details[raceId]) return
  setState({ details: { ...state.details, [raceId]: { status: 'loading' } } })
  request('races/' + encodeURIComponent(raceId)).then(
    (race) => {
      if (gen !== generation) return
      if (!race || typeof race !== 'object' || Array.isArray(race)) {
        setState({
          details: {
            ...state.details,
            [raceId]: { status: 'error', message: '赛事信息格式异常，已保留个人赛事记录。' },
          },
        })
        return
      }
      setState({ details: { ...state.details, [raceId]: { status: 'ready', race } } })
    },
    (error) => {
      if (gen !== generation) return
      setState({
        details: {
          ...state.details,
          [raceId]: {
            status: 'error',
            message: describeLoadError(error, '赛事信息暂时无法加载，已保留个人赛事记录。'),
          },
        },
      })
    },
  )
}

export function retryRaceDetail(raceId) {
  if (!raceId) return
  const details = { ...state.details }
  delete details[raceId]
  setState({ details })
  ensureRaceDetail(raceId)
}

export function rememberRaceDetail(race) {
  if (!race || typeof race.id !== 'string' || !race.id) return
  if (state.details[race.id]?.status === 'ready') return
  setState({ details: { ...state.details, [race.id]: { status: 'ready', race } } })
}

export async function addMyRace(race) {
  const raceId = typeof race === 'string' ? race : race?.id
  if (!raceId || !state.username) return false
  if (state.items.some((item) => item.raceId === raceId)) return true
  if (state.pending[raceId]) return false
  const gen = generation
  const now = new Date().toISOString()
  const raceObject = typeof race === 'object' && race && race.id === raceId ? race : null
  const detail = raceObject
    ? { status: 'ready', race: raceObject }
    : state.details[raceId]
  setState({
    items: [
      { raceId, selectedGroups: [], addedAt: now, updatedAt: now, optimistic: true },
      ...state.items,
    ],
    details: detail ? { ...state.details, [raceId]: detail } : state.details,
    pending: { ...state.pending, [raceId]: 'add' },
  })
  try {
    const saved = await createMyRace(raceId, [])
    if (gen !== generation) return false
    const record = normalizeServerRecord(saved)
    setState({
      items: state.items.map((item) =>
        item.raceId === raceId && record ? { ...item, ...record } : item,
      ),
      pending: withoutPending(state.pending, raceId),
      ...(state.notice?.kind === 'error' ? { notice: null } : {}),
    })
    return true
  } catch (error) {
    if (gen !== generation) return false
    // 失败回滚乐观新增，保留其它已有条目。
    setState({
      items: state.items.filter((item) => item.raceId !== raceId),
      pending: withoutPending(state.pending, raceId),
      notice: makeNotice('error', operationError('加入我的赛事', error)),
    })
    return false
  }
}

export async function removeMyRace(raceId) {
  if (!raceId || !state.username) return false
  if (state.pending[raceId]) return false
  const previousItems = state.items
  const target = previousItems.find((item) => item.raceId === raceId)
  if (!target) return true
  const index = previousItems.indexOf(target)
  const gen = generation
  setState({
    items: previousItems.filter((item) => item.raceId !== raceId),
    pending: { ...state.pending, [raceId]: 'remove' },
  })
  try {
    await deleteMyRace(raceId)
    if (gen !== generation) return false
    setState({
      pending: withoutPending(state.pending, raceId),
      ...(state.notice?.kind === 'error' ? { notice: null } : {}),
    })
    return true
  } catch (error) {
    if (gen !== generation) return false
    if (error?.status === 404) {
      // 服务端已不存在（例如另一台设备已移出）：视为已移出。
      setState({ pending: withoutPending(state.pending, raceId) })
      return true
    }
    const items = [...state.items]
    if (!items.some((item) => item.raceId === raceId)) {
      items.splice(Math.min(index, items.length), 0, target)
    }
    setState({
      items,
      pending: withoutPending(state.pending, raceId),
      notice: makeNotice('error', operationError('移除我的赛事', error, { rollback: true })),
    })
    return false
  }
}

export async function updateMyRaceGroups(raceId, groups) {
  if (!raceId || !state.username) return false
  const current = state.items.find((item) => item.raceId === raceId)
  if (!current) return false
  const next = normalizeGroups(groups)
  const previous = current.selectedGroups
  if (sameGroups(previous, next)) return true
  if (state.pending[raceId] === 'groups') return false
  const gen = generation
  setState({
    items: state.items.map((item) =>
      item.raceId === raceId ? { ...item, selectedGroups: next } : item,
    ),
    pending: { ...state.pending, [raceId]: 'groups' },
  })
  try {
    const saved = await updateMyRace(raceId, next)
    if (gen !== generation) return false
    const record = normalizeServerRecord(saved)
    setState({
      items: state.items.map((item) =>
        item.raceId === raceId
          ? { ...item, ...(record || {}), raceId, selectedGroups: record ? record.selectedGroups : next }
          : item,
      ),
      pending: withoutPending(state.pending, raceId),
      ...(state.notice?.kind === 'error' ? { notice: null } : {}),
    })
    return true
  } catch (error) {
    if (gen !== generation) return false
    setState({
      items: state.items.map((item) =>
        item.raceId === raceId ? { ...item, selectedGroups: previous } : item,
      ),
      pending: withoutPending(state.pending, raceId),
      notice: makeNotice(
        'error',
        error?.status === 404
          ? '保存组别失败，未同步：该赛事已不在个人赛事中，请刷新后重试。'
          : operationError('保存组别', error),
      ),
    })
    return false
  }
}

export function toggleMyRaceGroup(raceId, groupName, checked) {
  const item = state.items.find((entry) => entry.raceId === raceId)
  if (!item || state.pending[raceId]) return false
  return updateMyRaceGroups(raceId, toggleGroupSelection(item.selectedGroups, groupName, checked))
}
