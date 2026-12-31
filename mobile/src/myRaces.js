// 阶段 01：移动端「我的赛事」服务端化与本地旧数据迁移的纯逻辑（可被 node --test 直接测试）。
// 与 frontend/src/data/myRaces.js 保持同步：除 localStorage 键与展示文案外的纯逻辑需两处一并修改。
// 服务端接口归属只取会话：GET/POST /api/v1/me/races，
// PUT/DELETE /api/v1/me/races/:raceId，migrate/(dry-run|apply) 与 migration-status。

export const MY_RACES_LOCAL_KEY = 'racepro:my-races:v1'
export const MY_RACES_BACKUP_KEY = 'racepro:my-races-backup-v1'
export const MY_RACES_API = 'me/races'
export const MY_RACES_MIGRATION_STATUS_API = 'me/races/migration-status'
export const MY_RACES_DRY_RUN_API = 'me/races/migrate/dry-run'
export const MY_RACES_APPLY_API = 'me/races/migrate/apply'
export const DATA_MIGRATION_ROUTE = '/data-migration'

export const MIGRATION_ACTION_LABELS = {
  insert: '新增',
  same: '一致',
  overwrite: '以服务端为准覆盖本地',
  invalid: '无效跳过',
}

export const MIGRATION_ACTION_NOTES = {
  insert: '应用时新增到账号。',
  same: '与服务端一致，不会改动。',
  overwrite: '应用时以服务端为准，不会用本地旧值覆盖服务端。',
  invalid: '该条目无法迁移，将跳过；不影响其它条目。',
}

export const MIGRATION_CHANGED_FIELD_LABELS = {
  selectedGroups: '实际参加组别',
  addedAt: '加入时间',
  updatedAt: '更新时间',
}

function defaultStorage() {
  return typeof window !== 'undefined' ? window.localStorage : null
}

export function normalizeGroups(value) {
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

export function sameGroups(a, b) {
  const left = normalizeGroups(a)
  const right = normalizeGroups(b)
  if (left.length !== right.length) return false
  const set = new Set(left)
  return right.every((item) => set.has(item))
}

export function toggleGroupSelection(selectedGroups, groupName, checked) {
  const current = normalizeGroups(selectedGroups)
  const name = String(groupName || '').trim()
  if (!name) return current
  const shouldSelect = typeof checked === 'boolean' ? checked : !current.includes(name)
  if (shouldSelect) return current.includes(name) ? current : [...current, name]
  return current.filter((item) => item !== name)
}

// 读取移动端旧键 racepro:my-races:v1（只读；登录后不再写回该键）。
// 返回原始对象数组，保留本地快照（name/groups 等）用于迁移展示与备份。
export function readRawLocalItems(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(MY_RACES_LOCAL_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed.filter((item) => item && typeof item === 'object' && !Array.isArray(item))
  } catch {
    return []
  }
}

export function countLocalMyRaces(storage = defaultStorage()) {
  return readRawLocalItems(storage).length
}

// 本地快照里的赛事名称仅作为迁移展示/降级卡片的兜底，不作为账号数据。
export function localSnapshotNames(rawItems = []) {
  const names = {}
  for (const item of rawItems) {
    if (typeof item?.id !== 'string') continue
    const id = item.id.trim()
    const name = typeof item.name === 'string' ? item.name.trim() : ''
    if (id && name && !names[id]) names[id] = name
  }
  return names
}

// 迁移映射：本地 id → raceId；本地没有参与组别字段时 selectedGroups 为 []；
// 本地 groups 只是赛事缓存，不迁入；addedAt 仅在本地已有该字段时带出。
export function buildMigrationItems(rawItems = []) {
  return rawItems.map((item) => {
    const raceId = typeof item?.id === 'string' ? item.id : ''
    const migrated = {
      raceId,
      selectedGroups: normalizeGroups(item?.selectedGroups),
    }
    if (typeof item?.addedAt === 'string' && item.addedAt.trim())
      migrated.addedAt = item.addedAt.trim()
    return migrated
  })
}

export function migrationItemLabel(row, names = {}) {
  const raceId = typeof row?.raceId === 'string' ? row.raceId : ''
  const name = raceId ? names[raceId] : ''
  return name || raceId || '（空赛事 ID）'
}

export function formatGroups(groups) {
  const list = normalizeGroups(groups)
  return list.length ? list.join('、') : '未选择组别'
}

export function formatChangedFields(fields) {
  if (!Array.isArray(fields) || !fields.length) return '—'
  return fields
    .filter((field) => typeof field === 'string' && field)
    .map((field) => MIGRATION_CHANGED_FIELD_LABELS[field] || field)
    .join('、') || '—'
}

export function formatTimestamp(value) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return String(value)
  const pad = (number) => String(number).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export function migrationActionLabel(action) {
  return MIGRATION_ACTION_LABELS[action] || '无效跳过'
}

export function migrationActionNote(action) {
  return MIGRATION_ACTION_NOTES[action] || MIGRATION_ACTION_NOTES.invalid
}

export function summarizeDryRunItems(items = []) {
  const summary = { insert: 0, same: 0, overwrite: 0, invalid: 0 }
  for (const item of items) {
    if (Object.hasOwn(summary, item?.action)) summary[item.action] += 1
  }
  return summary
}

export function normalizeDryRunResult(response) {
  const items = (Array.isArray(response?.items) ? response.items : []).map((row) => {
    const action = Object.hasOwn(MIGRATION_ACTION_LABELS, row?.action) ? row.action : 'invalid'
    const authority = row?.authority && typeof row.authority === 'object'
      ? {
          selectedGroups: normalizeGroups(row.authority.selectedGroups),
          addedAt: row.authority.addedAt ?? null,
          updatedAt: row.authority.updatedAt ?? null,
        }
      : null
    // invalid 行的 local 可能为 null（服务端契约），保留 null 避免展示虚假的本地组别。
    const local = row?.local && typeof row.local === 'object'
      ? {
          selectedGroups: normalizeGroups(row.local.selectedGroups),
          ...(row.local.addedAt ? { addedAt: row.local.addedAt } : {}),
        }
      : null
    return {
      raceId: typeof row?.raceId === 'string' ? row.raceId : '',
      action,
      authority,
      local,
      changedFields: Array.isArray(row?.changedFields)
        ? row.changedFields.filter((field) => typeof field === 'string')
        : [],
    }
  })
  const summary = response?.summary && typeof response.summary === 'object'
    ? {
        insert: Number(response.summary.insert) || 0,
        same: Number(response.summary.same) || 0,
        overwrite: Number(response.summary.overwrite) || 0,
        invalid: Number(response.summary.invalid) || 0,
      }
    : summarizeDryRunItems(items)
  return { items, summary }
}

export function validDryRunCount(summary) {
  if (!summary) return 0
  return (Number(summary.insert) || 0) + (Number(summary.same) || 0) + (Number(summary.overwrite) || 0)
}

function count(value) {
  return Number.isFinite(Number(value)) ? Number(value) : 0
}

export function normalizeApplyResult(response) {
  const failed = (Array.isArray(response?.failed) ? response.failed : [])
    .map((item) => ({
      raceId: typeof item?.raceId === 'string' ? item.raceId : '',
      reason: typeof item?.reason === 'string' && item.reason ? item.reason : '迁移失败',
    }))
  return {
    inserted: count(response?.inserted),
    same: count(response?.same),
    overwritten: count(response?.overwritten),
    skipped: count(response?.skipped),
    failed,
  }
}

// 失败项重试只提交 failed 里的 raceId；合并时累计次数，failed 以本次重试的剩余失败为准。
export function mergeApplyResults(previous, next) {
  if (!previous) return next
  return {
    inserted: previous.inserted + next.inserted,
    same: previous.same + next.same,
    overwritten: previous.overwritten + next.overwritten,
    skipped: previous.skipped + next.skipped,
    failed: next.failed,
  }
}

export function hasFailedItems(result) {
  return Boolean(result && Array.isArray(result.failed) && result.failed.length > 0)
}

export function retryItemsFor(items, result) {
  const failedIds = new Set((result?.failed || []).map((item) => item.raceId))
  if (!failedIds.size) return []
  return (items || []).filter((item) => failedIds.has(item.raceId))
}

// 「全部成功」：无失败、无跳过（无效项不被静默丢弃），且确实处理了条目。
export function isApplyFullySuccessful(result) {
  if (!result || !Array.isArray(result.failed)) return false
  if (result.failed.length > 0) return false
  if (count(result.skipped) > 0) return false
  return count(result.inserted) + count(result.same) + count(result.overwritten) > 0
}

// 清理本地旧键的硬条件：用户显式勾选 + 本次应用全部成功。
export function shouldCleanLocal({ cleanLocal = false, result = null } = {}) {
  return Boolean(cleanLocal) && isApplyFullySuccessful(result)
}

export function backupLocalMyRaces(storage = defaultStorage(), now = new Date()) {
  const items = readRawLocalItems(storage)
  const backup = {
    exportedAt: now.toISOString(),
    source: MY_RACES_LOCAL_KEY,
    count: items.length,
    items,
  }
  try {
    storage?.setItem(MY_RACES_BACKUP_KEY, JSON.stringify(backup))
  } catch {
    // 本地存储不可用时仍返回备份对象，由调用方决定是否可继续。
  }
  return backup
}

export function readMyRacesBackup(storage = defaultStorage()) {
  try {
    const raw = storage?.getItem(MY_RACES_BACKUP_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) return null
    return parsed
  } catch {
    return null
  }
}

export function backupMatchesLocal(backup, rawItems = []) {
  if (!backup || !Array.isArray(backup.items)) return false
  return JSON.stringify(backup.items) === JSON.stringify(rawItems)
}

export function isBackupReady(storage = defaultStorage(), rawItems = readRawLocalItems(storage)) {
  return backupMatchesLocal(readMyRacesBackup(storage), rawItems)
}

export function backupFilename(backup) {
  const date = typeof backup?.exportedAt === 'string' ? backup.exportedAt.slice(0, 10) : 'backup'
  return `racepro-mobile-my-races-backup-${date}.json`
}

export function clearLocalMyRaces(storage = defaultStorage()) {
  try {
    storage?.removeItem(MY_RACES_LOCAL_KEY)
  } catch {
    // 忽略清理失败
  }
}

export function normalizeServerRecord(record) {
  if (!record || typeof record.raceId !== 'string' || !record.raceId) return null
  return {
    raceId: record.raceId,
    addedAt: typeof record.addedAt === 'string' ? record.addedAt : null,
    selectedGroups: normalizeGroups(record.selectedGroups),
    updatedAt: typeof record.updatedAt === 'string' ? record.updatedAt : null,
  }
}

export function normalizeServerList(value) {
  if (!Array.isArray(value)) return []
  return value.map(normalizeServerRecord).filter(Boolean)
}

export function normalizeMigrationStatus(value) {
  return {
    migrated: Boolean(value?.migrated),
    migratedAt: typeof value?.migratedAt === 'string' ? value.migratedAt : null,
  }
}

export function myRacePath(raceId) {
  return `${MY_RACES_API}/${encodeURIComponent(String(raceId))}`
}

export function shouldOfferMigration({ migrated, localCount }) {
  return localCount > 0 && migrated !== true
}
