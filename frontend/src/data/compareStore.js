// 多赛事对比选择（内存级共享选择）：支持跨页面加入/取消、上限 4 场与去重。纯函数式状态，无 DOM 依赖。
import { MAX_COMPARE_RACES, compareLimitMessage, normalizeCompareSelection } from './raceCompare.js'

let entries = []
const listeners = new Set()

function emit() {
  for (const listener of [...listeners]) listener()
}

export function subscribeCompare(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function getCompareEntries() {
  return entries
}

export function isInCompare(raceId) {
  return entries.some((entry) => entry.raceId === raceId)
}

export function addCompareRace(race, { selectedGroups = [] } = {}) {
  const raceId = typeof race === 'string' ? race : String(race?.id ?? race?.raceId ?? '').trim()
  if (!raceId) return { ok: false, reason: 'missing', message: '缺少赛事信息，无法加入对比。' }
  const groups = Array.isArray(selectedGroups)
    ? selectedGroups.filter((name) => typeof name === 'string' && name.trim()).map((name) => name.trim())
    : []
  if (entries.some((entry) => entry.raceId === raceId)) return { ok: true, reason: 'exists' }
  if (entries.length >= MAX_COMPARE_RACES) {
    return { ok: false, reason: 'limit', message: compareLimitMessage(MAX_COMPARE_RACES) }
  }
  const normalized = typeof race === 'string' || !race ? null : race
  entries = [...entries, { raceId, race: normalized, selectedGroups: groups }]
  emit()
  return { ok: true, reason: 'add' }
}

export function removeCompareRace(raceId) {
  const id = String(raceId ?? '').trim()
  const next = entries.filter((entry) => entry.raceId !== id)
  if (next.length === entries.length) return false
  entries = next
  emit()
  return true
}

export function toggleCompareRace(race, options = {}) {
  const raceId = typeof race === 'string' ? race : String(race?.id ?? race?.raceId ?? '').trim()
  if (isInCompare(raceId)) {
    removeCompareRace(raceId)
    return { ok: true, reason: 'removed' }
  }
  return addCompareRace(race, options)
}

// 已有条目在再次加入时顺带更新最新赛事数据，保持对比数据与最新加载结果一致。
export function refreshCompareRace(race) {
  if (typeof race === 'string' || !race) return
  const raceId = String(race?.id ?? race?.raceId ?? '').trim()
  if (!raceId) return
  const index = entries.findIndex((entry) => entry.raceId === raceId)
  if (index < 0) return
  const current = entries[index]
  if (current.race === race) return
  entries = entries.map((entry, at) => (at === index ? { ...entry, race } : entry))
  emit()
}

export function clearCompare() {
  if (!entries.length) return
  entries = []
  emit()
}

// 同步 store 快照（测试/非 React 场景可用）。
export function snapshotCompare() {
  return normalizeCompareSelection(entries.map((entry) => entry.raceId), MAX_COMPARE_RACES)
}

export function __resetCompareForTests() {
  entries = []
  emit()
}
