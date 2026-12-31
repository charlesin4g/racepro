// 阶段 01：个人赛事（我的赛事）服务端读写 + 本地旧数据迁移辅助。
// 与 mobile/src/myRaces.js 保持同步：除 localStorage 键与展示文案外的纯逻辑需两处一并修改。
// 接口路径族：/api/v1/me/races（GET/POST/PUT/DELETE）、/migrate/dry-run、/migrate/apply、/migration-status。
// 归属只由服务端会话决定，前端不传 userId。raceId 可含任意文本，路径中做 URL 编码。
import { request } from '../apiClient.js'

export const MY_RACES_API = 'me/races'
export const MY_RACES_LOCAL_KEY = 'race-assistant-my-races-v1'

export const MIGRATION_ACTIONS = ['insert', 'same', 'overwrite', 'invalid']
export const MIGRATION_ACTION_LABELS = {
  insert: '新增',
  same: '一致',
  overwrite: '以服务端为准覆盖本地',
  invalid: '无效跳过',
}
export const MIGRATION_ACTION_DETAILS = {
  insert: '服务端没有该赛事，将新增到当前账号。',
  same: '与服务端已有记录一致，无需变更。',
  overwrite: '以服务端当前值为准，不采用本地旧值。',
  invalid: '记录无效，应用时将跳过。',
}
export const MIGRATION_ACTION_TONES = {
  insert: 'g',
  same: 'b',
  overwrite: 'a',
  invalid: 'r',
}
export const MIGRATION_FIELD_LABELS = {
  raceId: '赛事 ID',
  selectedGroups: '实际参加组别',
  addedAt: '加入时间',
  updatedAt: '更新时间',
}

function defaultStorage() {
  return typeof window !== 'undefined' ? window.localStorage : null
}

// ---------- 本地旧数据（只读检测 / 备份 / 显式清理） ----------

// 原样读取旧键内容：容错解析，数组内容不做过滤或改写（兼容历史上写入的任意条目）。
export function readLocalLegacyRaces(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(MY_RACES_LOCAL_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

export function hasLocalLegacyRaces(storage = defaultStorage()) {
  return readLocalLegacyRaces(storage).length > 0
}

// 仅在迁移页「全部成功 + 用户显式勾选」时调用；其他位置不得删除本地旧数据。
export function clearLocalLegacyRaces(storage = defaultStorage()) {
  try {
    storage?.removeItem(MY_RACES_LOCAL_KEY)
  } catch {
    // 忽略浏览器存储不可用
  }
}

function pad2(value) {
  return String(value).padStart(2, '0')
}

// 备份文件名时间戳：本地时间 YYYYMMDD-HHmmss。
export function backupTimestamp(date = new Date()) {
  const value = date instanceof Date ? date : new Date(date)
  if (Number.isNaN(value.getTime())) return '00000000-000000'
  return `${value.getFullYear()}${pad2(value.getMonth() + 1)}${pad2(value.getDate())}-${pad2(value.getHours())}${pad2(value.getMinutes())}${pad2(value.getSeconds())}`
}

export function backupFileName(date = new Date()) {
  return `racepro-my-races-backup-${backupTimestamp(date)}.json`
}

// 导出备份结构：含导出时间与原始本地记录；只构造数据，不写任何存储。
export function buildMyRacesBackup(items, now = new Date()) {
  const list = Array.isArray(items) ? items : []
  const exportedAt = (now instanceof Date ? now : new Date(now)).toISOString()
  return {
    key: MY_RACES_LOCAL_KEY,
    exportedAt,
    count: list.length,
    items: list,
  }
}

// ---------- 迁移请求载荷映射 ----------

// 旧版本地 addedAt 可能是 YYYY-MM-DD；统一成可解析的 ISO 时间，非法值不提交。
export function normalizeMigrationAddedAt(value) {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!text) return undefined
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (dateOnly) {
    const year = Number(dateOnly[1])
    const month = Number(dateOnly[2])
    const day = Number(dateOnly[3])
    const date = new Date(Date.UTC(year, month - 1, day))
    if (
      date.getUTCFullYear() !== year ||
      date.getUTCMonth() !== month - 1 ||
      date.getUTCDate() !== day
    ) return undefined
    return date.toISOString()
  }
  const time = Date.parse(text)
  if (Number.isNaN(time)) return undefined
  return new Date(time).toISOString()
}

// 把浏览器旧记录映射为接口 items：只提交 raceId / selectedGroups / addedAt。
// 赛事快照（name/date/location 等）仅用于页面展示，不发给后端。
export function toMigrationItems(localItems) {
  return (Array.isArray(localItems) ? localItems : []).map((item) => {
    if (item === null || item === undefined) return { raceId: item }
    if (typeof item !== 'object' || Array.isArray(item)) return { raceId: item }
    const payload = { raceId: item.raceId }
    if (Array.isArray(item.selectedGroups)) {
      // 与定稿后端校验口径一致：只接受字符串数组并做 trim/去重保序。
      payload.selectedGroups = normalizeSelectedGroups(item.selectedGroups)
    }
    const addedAt = normalizeMigrationAddedAt(item.addedAt)
    if (addedAt) payload.addedAt = addedAt
    return payload
  })
}

// ---------- 服务端接口 ----------

function racePath(raceId) {
  return `${MY_RACES_API}/${encodeURIComponent(String(raceId ?? ''))}`
}

export function listMyRaces() {
  return request(MY_RACES_API)
}

export function addMyRace({ raceId, selectedGroups } = {}) {
  const payload = { raceId }
  if (selectedGroups !== undefined) payload.selectedGroups = selectedGroups
  return request(MY_RACES_API, 'POST', payload)
}

export function updateMyRaceGroups(raceId, selectedGroups) {
  return request(racePath(raceId), 'PUT', { selectedGroups })
}

export function deleteMyRace(raceId) {
  return request(racePath(raceId), 'DELETE')
}

export function dryRunMyRaceMigration(items) {
  return request(`${MY_RACES_API}/migrate/dry-run`, 'POST', {
    items: Array.isArray(items) ? items : [],
  })
}

export function applyMyRaceMigration(items) {
  return request(`${MY_RACES_API}/migrate/apply`, 'POST', {
    items: Array.isArray(items) ? items : [],
  })
}

export function getMyRaceMigrationStatus() {
  return request(`${MY_RACES_API}/migration-status`)
}

// ---------- 记录与结果归一化 ----------

export function normalizeSelectedGroups(value) {
  if (!Array.isArray(value)) return []
  const seen = new Set()
  const groups = []
  for (const raw of value) {
    if (typeof raw !== 'string') continue
    const text = raw.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    groups.push(text)
  }
  return groups
}

export function normalizeMyRaceRecord(record) {
  if (!record || typeof record !== 'object') return null
  const raceId = typeof record.raceId === 'string' ? record.raceId : ''
  if (!raceId) return null
  return {
    raceId,
    addedAt: typeof record.addedAt === 'string' ? record.addedAt : '',
    selectedGroups: normalizeSelectedGroups(record.selectedGroups),
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : '',
  }
}

export function normalizeMigrationStatus(status) {
  return {
    migrated: Boolean(status?.migrated),
    migratedAt: typeof status?.migratedAt === 'string' && status.migratedAt ? status.migratedAt : null,
  }
}

export function myRacesErrorMessage(error, fallback = '操作失败，请稍后重试。') {
  if (error?.status === 401) return '登录已失效，请重新登录。'
  const message = typeof error?.message === 'string' ? error.message.trim() : ''
  return message || fallback
}

// ---------- 迁移结果文案 / 归一化 ----------

export function migrationActionLabel(action) {
  return MIGRATION_ACTION_LABELS[action] || '未知状态'
}

export function migrationActionDetail(action) {
  return MIGRATION_ACTION_DETAILS[action] || ''
}

export function migrationActionTone(action) {
  return MIGRATION_ACTION_TONES[action] || 's'
}

export function formatGroupList(value) {
  if (value === null || value === undefined) return '—'
  if (!Array.isArray(value)) return '未选择组别'
  const groups = normalizeSelectedGroups(value)
  return groups.length ? groups.join('、') : '未选择组别'
}

export function formatChangedFields(fields) {
  if (!Array.isArray(fields) || fields.length === 0) return '—'
  return fields
    .filter((field) => typeof field === 'string' && field)
    .map((field) => MIGRATION_FIELD_LABELS[field] || field)
    .join('、') || '—'
}

function normalizeDryRunItem(item, index) {
  const action = MIGRATION_ACTIONS.includes(item?.action) ? item.action : 'invalid'
  const raceId = typeof item?.raceId === 'string' ? item.raceId : ''
  const authority = item?.authority && typeof item.authority === 'object'
    ? {
        selectedGroups: normalizeSelectedGroups(item.authority.selectedGroups),
        addedAt: typeof item.authority.addedAt === 'string' ? item.authority.addedAt : '',
        updatedAt: typeof item.authority.updatedAt === 'string' ? item.authority.updatedAt : '',
      }
    : null
  const local = item?.local && typeof item.local === 'object'
    ? {
        selectedGroups: normalizeSelectedGroups(item.local.selectedGroups),
        addedAt: typeof item.local.addedAt === 'string' ? item.local.addedAt : '',
      }
    : null
  return {
    key: `${raceId || 'invalid'}-${index}`,
    raceId,
    action,
    authority,
    local,
    changedFields: Array.isArray(item?.changedFields)
      ? item.changedFields.filter((field) => typeof field === 'string')
      : [],
  }
}

export function normalizeDryRunResult(data) {
  const items = (Array.isArray(data?.items) ? data.items : []).map(normalizeDryRunItem)
  const derived = { insert: 0, same: 0, overwrite: 0, invalid: 0 }
  for (const item of items) derived[item.action] += 1
  const raw = data?.summary && typeof data.summary === 'object' ? data.summary : {}
  const pick = (key) => (Number.isFinite(raw[key]) ? raw[key] : derived[key])
  return {
    items,
    summary: {
      insert: pick('insert'),
      same: pick('same'),
      overwrite: pick('overwrite'),
      invalid: pick('invalid'),
    },
  }
}

export function normalizeApplyResult(data) {
  const count = (value) => (Number.isFinite(value) ? value : 0)
  const failed = (Array.isArray(data?.failed) ? data.failed : []).map((item) => ({
    raceId: typeof item?.raceId === 'string' ? item.raceId : String(item?.raceId ?? ''),
    reason: typeof item?.reason === 'string' && item.reason.trim() ? item.reason.trim() : '迁移失败',
  }))
  return {
    inserted: count(data?.inserted),
    same: count(data?.same),
    overwritten: count(data?.overwritten),
    skipped: count(data?.skipped),
    failed,
  }
}

// 重试失败项时累加此前成功计数，失败列表以本次结果为准。
export function mergeApplyResult(previous, next) {
  if (!previous) return next
  return {
    inserted: previous.inserted + next.inserted,
    same: previous.same + next.same,
    overwritten: previous.overwritten + next.overwritten,
    skipped: previous.skipped + next.skipped,
    failed: next.failed,
  }
}

// 仅「全部成功（无失败、无跳过）且用户显式勾选清理」才允许删除本地旧键。
export function canCleanLocalAfterApply(result, checked) {
  if (!checked || !result) return false
  return result.failed.length === 0 && result.skipped === 0
}
