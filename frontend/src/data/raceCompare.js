// 多赛事同屏对比：行构造、组别维度解析、去重、数量上限与空值处理。纯函数，无 DOM 依赖。
import { groupItraPoints } from '../pages/race-detail-utils.mjs'
import { parseOfficialDistanceKm, parseOfficialElevation } from './raceOfficialStats.js'
import { statusMap } from './status.js'

export const MAX_COMPARE_RACES = 4
export const MIN_COMPARE_RACES = 2
export const PENDING_TEXT = '待公布'
// 对比组别选择器里显式选择「赛事级（不选组别）」的哨兵值。
export const RACE_LEVEL_GROUP = '__race__'

const text = (value) => {
  const result = String(value ?? '').trim()
  return result && result !== '\uFFFD' ? result : ''
}

// 重复 raceId 去重、去掉空 id、限制上限；顺序保持用户选择顺序。
export function normalizeCompareSelection(ids = [], limit = MAX_COMPARE_RACES) {
  const seen = new Set()
  const list = []
  for (const raw of Array.isArray(ids) ? ids : []) {
    const id = typeof raw === 'string' ? raw.trim() : String(raw ?? '').trim()
    if (!id || seen.has(id)) continue
    seen.add(id)
    list.push(id)
  }
  return { ids: list.slice(0, limit), overflow: Math.max(0, list.length - limit), truncated: list.length > limit }
}

export function canAddToCompare(ids, raceId, limit = MAX_COMPARE_RACES) {
  const normalized = normalizeCompareSelection(ids, limit).ids
  if (!raceId) return { allowed: false, reason: 'missing' }
  if (normalized.includes(raceId)) return { allowed: true, reason: 'exists' }
  if (normalized.length >= limit) return { allowed: false, reason: 'limit' }
  return { allowed: true, reason: 'add' }
}

export function compareLimitMessage(limit = MAX_COMPARE_RACES) {
  return `最多同时对比 ${limit} 场赛事，请先取消一场再添加。`
}

function groupList(race) {
  return Array.isArray(race?.groups) ? race.groups.filter((group) => group && typeof group === 'object') : []
}

export function groupNamesForRace(race) {
  const seen = new Set()
  const names = []
  for (const group of groupList(race)) {
    const name = text(group.name)
    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

export function findGroup(race, groupName) {
  const wanted = text(groupName).toLowerCase()
  if (!wanted) return null
  return groupList(race).find((group) => text(group.name).toLowerCase() === wanted)
    || groupList(race).find((group) => text(group.code).toLowerCase() === wanted)
    || null
}

// 当前选中的组别；无选择时默认第一组；没有组别返回 null。
export function resolveSelectedGroup(race, groupName) {
  const matched = findGroup(race, groupName)
  if (matched) return matched
  return groupList(race)[0] || null
}

// 字符串数值 → 展示文本；纯数字且无单位时附加单位，其它文本（如「候选制」）原样展示。
export function displayValue(value, unit = '') {
  const raw = text(value)
  if (!raw) return ''
  if (!unit) return raw
  return /^[+-]?\d+(?:\.\d+)?$/.test(raw) ? `${raw} ${unit}` : raw
}

// 距离文本：优先解析官方统计，若为单一数字补单位，保留原始多值文本。
export function distanceText(group, race) {
  const source = text(group?.actualDistance) ? group.actualDistance
    : text(group?.distance) ? group.distance
      : race?.distance
  const parsed = parseOfficialDistanceKm(source)
  if (!parsed) return text(source)
  return /\d+(?:\.\d+)?\s*(?:km|公里|米|m)\b/i.test(text(source)) || /公里|千米|米/.test(text(source))
    ? text(source)
    : `${parsed} km`
}

export function elevationText(group, race) {
  const source = text(group?.elevation) || text(race?.elevation)
  if (!source) return ''
  const { gain, loss } = parseOfficialElevation(source)
  if (gain && loss) return `+${gain} / -${loss} m`
  if (gain) return `+${gain} m`
  return source
}

export function feeText(group, race = null) {
  const fee = text(group?.fee) || text(race?.fee) || text(race?.form?.fee)
  const early = text(group?.earlyBirdFee)
  const earlyUntil = text(group?.earlyBirdUntil)
  const parts = []
  if (fee) parts.push(displayValue(fee, '元'))
  if (early) parts.push(`早鸟 ${displayValue(early, '元')}${earlyUntil ? `（至 ${earlyUntil}）` : ''}`)
  return parts.join(' / ')
}

function firstText(...values) {
  for (const value of values) {
    const result = text(value)
    if (result) return result
  }
  return ''
}

export function itraPointsText(group) {
  const points = text(groupItraPoints(group))
  return points ? displayValue(points, '分') : ''
}

export function requirementLines(group) {
  if (!group) return []
  const parts = [group.qualifying, group.experience, group.description, group.other]
    .map((part) => text(part))
    .filter(Boolean)
  return parts.length ? parts : []
}

// 对比列表：按赛事列，表头为赛事名；每场可各自选一个组别，缺组别回退赛事级。
export function buildCompareColumns(entries = [], groupSelections = {}) {
  let index = 0
  return entries.map((entry) => {
    const race = entry?.race || entry || {}
    const raceId = text(race.id ?? race.raceId)
    const groups = groupNamesForRace(race)
    const wanted = groupSelections?.[raceId]
    const explicitNone = wanted === RACE_LEVEL_GROUP
    const group = groups.length && !explicitNone ? resolveSelectedGroup(race, wanted) : null
    index += 1
    const statusKey = race.status || ''
    return {
      index,
      raceId,
      race,
      name: text(race.name) || '未命名赛事',
      groups,
      selectedGroupName: group ? text(group.name) : '',
      explicitGroup: explicitNone,
      explicitGroupName: explicitNone ? RACE_LEVEL_GROUP : '',
      group,
      rows: {
        date: text(race.date) ? [text(race.date), text(race.dateEnd)].filter(Boolean).join(' 至 ') : '',
        deadline: text(race.deadline).replace('T', ' '),
        region: text(race.region),
        type: race.type === 'trail' ? '越野' : race.type === 'marathon' ? '马拉松' : text(race.type),
        recommendation: Number.isFinite(Number(race.recommendationStars)) && Number(race.recommendationStars) > 0
          ? '★'.repeat(Math.min(5, Number(race.recommendationStars)))
          : '',
        status: statusMap[statusKey]?.label || text(race.status),
        distance: group ? distanceText(group, race) : distanceText(null, race),
        elevation: group ? elevationText(group, race) : elevationText(null, race),
        cutoff: displayValue(firstText(group?.cutoff, race?.cutoff)),
        startTime: displayValue(firstText(group?.startTime, race?.startTime).replace('T', ' ')),
        fee: feeText(group, race),
        itraPoints: itraPointsText(group),
        capacity: displayValue(firstText(group?.capacity, race?.form?.capacity, race?.capacity), '人'),
        requirements: requirementLines(group),
      },
    }
  })
}

export const COMPARE_ROWS = [
  { key: 'date', label: '赛事日期' },
  { key: 'deadline', label: '报名截止' },
  { key: 'region', label: '地区' },
  { key: 'type', label: '类型' },
  { key: 'recommendation', label: '推荐星级' },
  { key: 'status', label: '状态' },
]

export const COMPARE_GROUP_ROWS = [
  { key: 'distance', label: '距离 / 实际距离' },
  { key: 'elevation', label: '累计爬升' },
  { key: 'cutoff', label: '关门时长' },
  { key: 'startTime', label: '起跑时间' },
  { key: 'fee', label: '报名费 / 早鸟价' },
  { key: 'itraPoints', label: 'ITRA 积分' },
  { key: 'capacity', label: '名额' },
]

export function compareCell(value) {
  if (Array.isArray(value)) return value.length ? value.join('\n') : PENDING_TEXT
  const raw = text(value)
  return raw || PENDING_TEXT
}

// 对比表格数据：每一行带 cells 数组，空值统一 PENDING_TEXT，不显示 0 占位。
export function buildCompareTable(entries, groupSelections = {}) {
  const columns = buildCompareColumns(entries, groupSelections)
  const row = (key, label, read) => ({
    key,
    label,
    cells: columns.map((column) => {
      const value = read(column)
      return {
        text: compareCell(value),
        pending: compareCell(value) === PENDING_TEXT,
        list: Array.isArray(value) && value.length ? value : null,
      }
    }),
  })
  return {
    columns,
    raceRows: COMPARE_ROWS.map((item) => row(item.key, item.label, (column) => column.rows[item.key])),
    groupRows: COMPARE_GROUP_ROWS.map((item) => row(item.key, item.label, (column) => column.rows[item.key])),
    requirementRow: row('requirements', '参赛要求', (column) => column.rows.requirements),
  }
}

export function defaultGroupSelection(race, preferredGroups = []) {
  const names = groupNamesForRace(race)
  if (!names.length) return RACE_LEVEL_GROUP
  const preferred = (Array.isArray(preferredGroups) ? preferredGroups : [])
    .map((name) => text(name).toLowerCase())
    .filter(Boolean)
  const hit = names.find((name) => preferred.includes(name.toLowerCase()))
  return hit || names[0]
}

export default {
  MAX_COMPARE_RACES,
  MIN_COMPARE_RACES,
  PENDING_TEXT,
  RACE_LEVEL_GROUP,
  COMPARE_ROWS,
  COMPARE_GROUP_ROWS,
  normalizeCompareSelection,
  canAddToCompare,
  compareLimitMessage,
  groupNamesForRace,
  resolveSelectedGroup,
  buildCompareColumns,
  buildCompareTable,
  compareCell,
}
