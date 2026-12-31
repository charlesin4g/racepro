// 阶段 01：个人赛事（我的赛事）字段校验。首版只有 raceId 与 selectedGroups（实际参加组别 code）。
export const MY_RACE_LIMITS = {
  raceId: 200,
  groupName: 80,
  groups: 40,
}

function invalid(message) {
  return Object.assign(new Error(message), { status: 422 })
}

export function normalizeRaceId(value) {
  if (typeof value !== 'string') throw invalid('赛事 ID 格式错误。')
  const text = value.trim()
  if (!text) throw invalid('赛事 ID 不能为空。')
  if (text.length > MY_RACE_LIMITS.raceId) throw invalid(`赛事 ID 不能超过 ${MY_RACE_LIMITS.raceId} 个字符。`)
  return text
}

// 实际参加组别：字符串数组，去空白、去重、保持原顺序；空数组表示暂未选择组别。
export function normalizeSelectedGroups(value) {
  if (value === null || value === undefined) return []
  if (!Array.isArray(value)) throw invalid('实际参加组别格式错误。')
  if (value.length > MY_RACE_LIMITS.groups) throw invalid(`实际参加组别不能超过 ${MY_RACE_LIMITS.groups} 个。`)
  const seen = new Set()
  const groups = []
  for (const raw of value) {
    if (raw === null || raw === undefined) continue
    if (typeof raw !== 'string') throw invalid('实际参加组别应为文本。')
    const text = raw.trim()
    if (!text) continue
    if (text.length > MY_RACE_LIMITS.groupName) throw invalid(`组别名称不能超过 ${MY_RACE_LIMITS.groupName} 个字符。`)
    if (seen.has(text)) continue
    seen.add(text)
    groups.push(text)
  }
  return groups
}

// 合并更新：未提交字段沿用当前值；selectedGroups 传空数组表示清空。
export function buildMyRaceInput(data, current = {}) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw invalid('个人赛事格式错误')
  const has = (key) => Object.hasOwn(data, key)
  const raceId = has('raceId') ? normalizeRaceId(data.raceId) : (typeof current.raceId === 'string' ? current.raceId : '')
  if (!raceId) throw invalid('缺少赛事 ID。')
  let selectedGroups = Array.isArray(current.selectedGroups) ? current.selectedGroups : []
  if (has('selectedGroups')) selectedGroups = normalizeSelectedGroups(data.selectedGroups)
  return { raceId, selectedGroups }
}
