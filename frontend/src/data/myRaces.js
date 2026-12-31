// 阶段 01：个人赛事（我的赛事）服务端化 + 本地旧数据迁移。
// 服务端接口：GET/POST /api/v1/my-races、PUT/DELETE /api/v1/my-races/:raceId。
// raceId 允许任意文本，路径中做 URL 编码，与后端解码保持一致。
export const MY_RACES_API = 'my-races'
export const MY_RACES_LOCAL_KEY = 'race-assistant-my-races-v1'
export const MY_RACES_MIGRATED_KEY = 'racepro-my-races-migrated-v1'
export const MY_RACES_BACKUP_KEY = 'racepro-my-races-backup-v1'

export function readLocalMyRaces(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try {
    const raw = storage?.getItem(MY_RACES_LOCAL_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.raceId === 'string' && item.raceId) : []
  } catch {
    return []
  }
}

export function hasLocalMyRaces(storage) {
  return readLocalMyRaces(storage).length > 0
}

export function isMyRacesMigrated(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try { return storage?.getItem(MY_RACES_MIGRATED_KEY) === '1' } catch { return false }
}

export function markMyRacesMigrated(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try { storage?.setItem(MY_RACES_MIGRATED_KEY, '1') } catch { /* 忽略写入失败 */ }
}

export function clearLocalMyRaces(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try { storage?.removeItem(MY_RACES_LOCAL_KEY) } catch { /* 忽略写入失败 */ }
}

// 迁移前备份：把当前本地记录原样保存，便于下载留存与恢复。
export function backupLocalMyRaces(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  const items = readLocalMyRaces(storage)
  const backup = { exportedAt: new Date().toISOString(), count: items.length, items }
  try { storage?.setItem(MY_RACES_BACKUP_KEY, JSON.stringify(backup)) } catch { /* 忽略写入失败 */ }
  return backup
}

export function readMyRacesBackup(storage = typeof window !== 'undefined' ? window.localStorage : null) {
  try {
    const raw = storage?.getItem(MY_RACES_BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    return parsed && Array.isArray(parsed.items) ? parsed : null
  } catch { return null }
}

function encodeRaceId(raceId) {
  return encodeURIComponent(String(raceId))
}

export function fetchMyRaces() {
  return request('my-races')
}

export function createMyRace(raceId, selectedGroups = []) {
  return request('my-races', 'POST', { raceId, selectedGroups })
}

export function saveMyRaceGroups(raceId, selectedGroups) {
  return request('my-races/' + encodeRaceId(raceId), 'PUT', { selectedGroups })
}

export function deleteMyRace(raceId) {
  return request('my-races/' + encodeRaceId(raceId), 'DELETE')
}

import { request } from '../apiClient.js'

// dry-run 差异比较：以服务端（权威）为准，本地旧记录只用于发现「服务端缺失」的赛事与组别。
// 判定：
//  - 服务端有该赛事且组别一致 → 一致（不变）
//  - 服务端有该赛事但组别的本地值更多 → 保留服务端（覆盖本地），仅展示差异
//  - 服务端没有该赛事 → 新增导入
export function diffMyRaces(localItems, serverItems) {
  const serverMap = new Map((serverItems || []).map((item) => [item.raceId, item]))
  const rows = []
  for (const local of localItems || []) {
    const server = serverMap.get(local.raceId)
    const localGroups = normalizeGroups(local.selectedGroups)
    if (!server) {
      rows.push({
        raceId: local.raceId,
        name: local.name || local.raceId,
        localGroups,
        serverGroups: null,
        decision: 'add',
        decisionLabel: '新增导入',
        detail: localGroups.length ? `组别：${localGroups.join('、')}` : '未选择组别',
      })
    } else {
      const serverGroups = normalizeGroups(server.selectedGroups)
      const same = sameGroups(serverGroups, localGroups)
      rows.push({
        raceId: local.raceId,
        name: local.name || server.raceName || local.raceId,
        localGroups,
        serverGroups,
        decision: same ? 'same' : 'keepServer',
        decisionLabel: same ? '一致' : '以最新为准覆盖本地',
        detail: same ? '与服务端一致' : `服务端：${serverGroups.join('、') || '未选择组别'}；本地旧值：${localGroups.join('、') || '未选择组别'}`,
      })
    }
  }
  for (const server of serverItems || []) {
    if (!(localItems || []).some((local) => local.raceId === server.raceId)) {
      rows.push({
        raceId: server.raceId,
        name: server.raceName || server.raceId,
        localGroups: null,
        serverGroups: normalizeGroups(server.selectedGroups),
        decision: 'serverOnly',
        decisionLabel: '服务端已有',
        detail: '仅服务端存在，保持不动',
      })
    }
  }
  const counts = {
    add: rows.filter((row) => row.decision === 'add').length,
    same: rows.filter((row) => row.decision === 'same').length,
    keepServer: rows.filter((row) => row.decision === 'keepServer').length,
    serverOnly: rows.filter((row) => row.decision === 'serverOnly').length,
  }
  return { rows, counts }
}

function normalizeGroups(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const out = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const text = raw.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

function sameGroups(a, b) {
  if (a.length !== b.length) return false
  const set = new Set(a)
  return b.every((group) => set.has(group))
}

// 应用迁移：只新增服务端缺失的赛事；冲突项以服务端为准，不改写服务端。
// 返回逐条结果，失败项保留错误信息，调用方据此决定是否允许清理本地旧数据。
export async function applyMyRacesMigration(localItems, serverItems, { create = createMyRace } = {}) {
  const { rows } = diffMyRaces(localItems, serverItems)
  const results = []
  for (const row of rows) {
    if (row.decision !== 'add') {
      results.push({ raceId: row.raceId, decision: row.decision, ok: true })
      continue
    }
    try {
      await create(row.raceId, row.localGroups)
      results.push({ raceId: row.raceId, decision: 'add', ok: true })
    } catch (error) {
      results.push({ raceId: row.raceId, decision: 'add', ok: false, error: error?.message || '导入失败' })
    }
  }
  return {
    results,
    added: results.filter((item) => item.decision === 'add' && item.ok).length,
    failed: results.filter((item) => !item.ok).length,
  }
}
