// 阶段 01：个人赛事（我的赛事）字段校验与本地数据迁移判定。
// 只做纯计算（不发数据库请求），供接口层、隔离存储层与测试共用。
export const MY_RACE_LIMITS = {
  raceId: 200,
  groupName: 80,
  groups: 40,
  migrationItems: 1000,
}

function invalid(message) {
  return Object.assign(new Error(message), { status: 422 })
}

export function normalizeRaceId(value) {
  if (typeof value !== 'string') throw invalid('赛事 ID 格式错误。')
  const text = value.trim()
  if (!text) throw invalid('赛事 ID 不能为空。')
  if (text.length > MY_RACE_LIMITS.raceId)
    throw invalid(`赛事 ID 不能超过 ${MY_RACE_LIMITS.raceId} 个字符。`)
  return text
}

// 实际参加组别：只接受字符串数组。去首尾空白、丢弃空串、去重保序；最多 40 个，单个不超过 80 字符。
// 非数组或数组内非字符串、超限都明确返回 422，不做静默截断。
export function normalizeSelectedGroups(value) {
  if (!Array.isArray(value)) throw invalid('实际参加组别格式错误。')
  if (value.length > MY_RACE_LIMITS.groups)
    throw invalid(`实际参加组别不能超过 ${MY_RACE_LIMITS.groups} 个。`)
  const seen = new Set()
  const groups = []
  for (const raw of value) {
    if (typeof raw !== 'string') throw invalid('实际参加组别应为文本。')
    const text = raw.trim()
    if (!text) continue
    if (text.length > MY_RACE_LIMITS.groupName)
      throw invalid(`组别名称不能超过 ${MY_RACE_LIMITS.groupName} 个字符。`)
    if (seen.has(text)) continue
    seen.add(text)
    groups.push(text)
  }
  return groups
}

export function buildMyRaceCreate(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('个人赛事格式错误。')
  if (!Object.hasOwn(data, 'raceId') || data.raceId === undefined) throw invalid('缺少赛事 ID。')
  const raceId = normalizeRaceId(data.raceId)
  const selectedGroups = !Object.hasOwn(data, 'selectedGroups') || data.selectedGroups === undefined
    ? []
    : normalizeSelectedGroups(data.selectedGroups)
  return { raceId, selectedGroups }
}

export function buildMyRaceUpdate(data, raceId) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('个人赛事格式错误。')
  if (Object.hasOwn(data, 'raceId') && data.raceId !== undefined) {
    let bodyRaceId = null
    try {
      bodyRaceId = normalizeRaceId(data.raceId)
    } catch {}
    if (bodyRaceId !== raceId) throw invalid('不能修改赛事 ID。')
  }
  if (!Object.hasOwn(data, 'selectedGroups') || data.selectedGroups === undefined)
    throw invalid('缺少实际参加组别。')
  return { selectedGroups: normalizeSelectedGroups(data.selectedGroups) }
}

// 迁移 items 的请求级校验：必须为数组且不超过上限（不静默截断）。
export function validateMigrationItems(items) {
  if (!Array.isArray(items)) throw invalid('items 必须为数组。')
  if (items.length > MY_RACE_LIMITS.migrationItems)
    throw invalid(`单次迁移最多 ${MY_RACE_LIMITS.migrationItems} 条。`)
  return items
}

const ADDED_AT_PATTERN =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/i

// addedAt 可选：缺省/null 视为未提供；字符串需为可解析的 ISO 时间，归一化为 UTC ISO；非法返回 ok:false。
function parseMigrationAddedAt(value) {
  if (value === undefined || value === null) return { ok: true, value: null }
  if (typeof value !== 'string') return { ok: false }
  const text = value.trim()
  if (!text || text.length > 64 || !ADDED_AT_PATTERN.test(text)) return { ok: false }
  const time = Date.parse(text)
  if (!Number.isFinite(time)) return { ok: false }
  return { ok: true, value: new Date(time).toISOString() }
}

// 服务端存储值（可能来自历史数据）用于比较时的宽松归一化：只保留非空字符串，trim、去重保序。
function comparableGroups(groups) {
  if (!Array.isArray(groups)) return []
  const seen = new Set()
  const out = []
  for (const raw of groups) {
    if (typeof raw !== 'string') continue
    const text = raw.trim()
    if (!text || seen.has(text)) continue
    seen.add(text)
    out.push(text)
  }
  return out
}

// 组别比较口径：归一化后按数组内容保序相等（[a,b] 与 [b,a] 视为不同）。
export function sameSelectedGroups(localGroups, serverGroups) {
  const left = Array.isArray(localGroups) ? localGroups : []
  const right = comparableGroups(serverGroups)
  return left.length === right.length && left.every((item, index) => item === right[index])
}

// 对迁移条目逐条判定（不写库）。重复 raceId 保留第一条，后续条目判定为 invalid。
// 返回内部计划（含 normalizedRaceId 与 reason）供 dry-run 摘要与 apply 执行。
export function planMyRaceMigration(items, existingRecords = []) {
  const authorityByRaceId = new Map(existingRecords.map((record) => [record.raceId, record]))
  const seen = new Set()
  return items.map((rawItem) => {
    const item = rawItem && typeof rawItem === 'object' && !Array.isArray(rawItem) ? rawItem : null
    const raceId = item && Object.hasOwn(item, 'raceId') ? item.raceId : null
    const invalid = (reason) => ({
      raceId, action: 'invalid', authority: null, local: null, changedFields: [], reason,
    })
    if (!item) return invalid('个人赛事条目格式错误。')
    let normalizedRaceId
    try {
      normalizedRaceId = normalizeRaceId(item.raceId)
    } catch (error) {
      return invalid(error.message)
    }
    if (seen.has(normalizedRaceId)) return invalid('重复的赛事 ID，已跳过。')
    let selectedGroups
    try {
      selectedGroups = !Object.hasOwn(item, 'selectedGroups') || item.selectedGroups === undefined
        ? []
        : normalizeSelectedGroups(item.selectedGroups)
    } catch (error) {
      return invalid(error.message)
    }
    const addedAt = parseMigrationAddedAt(item.addedAt)
    if (!addedAt.ok) return invalid('加入时间格式无效。')
    seen.add(normalizedRaceId)
    const local = { selectedGroups, ...(addedAt.value ? { addedAt: addedAt.value } : {}) }
    const existing = authorityByRaceId.get(normalizedRaceId)
    if (!existing) {
      return {
        raceId, normalizedRaceId, action: 'insert',
        authority: null, local, changedFields: ['selectedGroups'],
      }
    }
    const authority = {
      selectedGroups: Array.isArray(existing.selectedGroups) ? existing.selectedGroups : [],
      addedAt: existing.addedAt,
      updatedAt: existing.updatedAt,
    }
    const same = sameSelectedGroups(selectedGroups, existing.selectedGroups)
    return {
      raceId, normalizedRaceId,
      action: same ? 'same' : 'overwrite',
      authority, local,
      changedFields: same ? [] : ['selectedGroups'],
    }
  })
}

export function summarizeMigration(plans) {
  const summary = { insert: 0, same: 0, overwrite: 0, invalid: 0 }
  for (const plan of plans) summary[plan.action] += 1
  return summary
}

export function dryRunMyRaceMigration(items, existingRecords) {
  const plans = planMyRaceMigration(items, existingRecords)
  return {
    items: plans.map(({ raceId, action, authority, local, changedFields }) => ({
      raceId, action, authority, local, changedFields,
    })),
    summary: summarizeMigration(plans),
  }
}
