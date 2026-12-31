// 训练管理页面状态与展示的纯逻辑：查询参数解析/序列化、日期/类型/周下钻筛选、趋势文案、
// 保存/删除后的本地同步。领域规则（校验、表单、统计、日历、装备）统一来自仓库根 shared/*，
// 此处只做移动端页面层的组合与展示格式化，不复制口径。
import {
  TRAINING_TYPES,
  emptyTrainingForm,
  formatDistance,
  formatDuration,
  todayISO,
  trainingFormFromRecord,
} from '../../shared/trainings.js'
import { filterTrainings, weekInfo } from '../../shared/trainingCalendar.js'

export const TRAINING_VIEWS = [
  { key: 'calendar', label: '日历' },
  { key: 'list', label: '列表' },
  { key: 'summary', label: '周汇总' },
]

export const TRAINING_RANGES = [
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
  { key: 'all', label: '全部' },
]

export const TRAINING_TYPE_FILTER_OPTIONS = [
  { value: 'all', label: '全部类型' },
  ...TRAINING_TYPES.map((item) => ({ value: item.value, label: item.label })),
]

function isKnownWeekKey(value) {
  const info = weekInfo(value)
  return Boolean(info && info.key === value)
}

function hasValue(value) {
  return value !== null && value !== undefined && value !== ''
}

// 从 URL 查询串解析视图状态（与 PC 的 parseTrainingQuery 口径一致，默认：日历 / 全部 / 全部类型）。
// week 必须是某个自然周的周一日期（即 weekInfo(...).key），否则视作无效忽略。
export function parseTrainingQuery(search = '') {
  const params = search instanceof URLSearchParams
    ? search
    : new URLSearchParams(typeof search === 'string' ? search : '')
  const rawView = params.get('view')
  const rawRange = params.get('range')
  const rawType = params.get('type')
  const rawWeek = params.get('week') || ''
  const view = TRAINING_VIEWS.some((item) => item.key === rawView) ? rawView : 'calendar'
  const range = TRAINING_RANGES.some((item) => item.key === rawRange) ? rawRange : 'all'
  const type = TRAINING_TYPES.some((item) => item.value === rawType) ? rawType : 'all'
  const week = isKnownWeekKey(rawWeek) ? rawWeek : ''
  return { view, range, type, week }
}

// 默认值不写入查询串，保持 URL 干净且便于分享/回退。
export function buildTrainingQuery({
  view = 'calendar',
  range = 'all',
  type = 'all',
  week = '',
} = {}) {
  const params = new URLSearchParams()
  if (view !== 'calendar') params.set('view', view)
  if (range !== 'all') params.set('range', range)
  if (type !== 'all') params.set('type', type)
  if (week && isKnownWeekKey(week)) params.set('week', week)
  return params.toString()
}

// 指定自然周内的训练记录（按日期倒序、同日按 id 倒序），用于周柱/周卡片下钻到列表。
export function itemsForWeek(items, weekKey, type = 'all') {
  const info = weekInfo(weekKey)
  if (!info) return []
  return (Array.isArray(items) ? items : [])
    .filter((item) =>
      (type === 'all' || item.type === type) &&
      item.date && item.date >= info.start && item.date <= info.end)
    .sort((a, b) =>
      (b.date || '').localeCompare(a.date || '') || Number(b.id || 0) - Number(a.id || 0))
}

// 周汇总只受训练类型筛选影响，不受日期范围（本周/本月/全部）影响。
export function filterTrainingsByType(items, type = 'all') {
  return (Array.isArray(items) ? items : []).filter((item) => type === 'all' || item.type === type)
}

// 日历/列表可见记录：
// - 列表视图带 week（周下钻）时按自然周 + 类型过滤；
// - 其余情况沿用 shared 的日期范围 + 类型筛选。
export function visibleTrainings(items, { view = 'calendar', range = 'all', type = 'all', week = '', now } = {}) {
  if (view === 'list' && week && isKnownWeekKey(week)) return itemsForWeek(items, week, type)
  return filterTrainings(items, { range, type, ...(now ? { now } : {}) })
}

// 日历格子里的简短摘要：`10.20k · RPE 5`（与 PC TrainingCalendar 口径一致）。
export function trainingChipDetail(item) {
  const parts = []
  if (hasValue(item?.distanceKm)) parts.push(`${Number(item.distanceKm).toFixed(2)}k`)
  if (hasValue(item?.rpe)) parts.push(`RPE ${item.rpe}`)
  return parts.join(' · ')
}

// 列表行的摘要：`10.20 km · 52 min · +120 m · RPE 5`（与 PC TrainingList 口径一致）。
export function trainingListDetails(item) {
  const parts = []
  if (hasValue(item?.distanceKm)) parts.push(`${Number(item.distanceKm).toFixed(2)} km`)
  if (hasValue(item?.durationMin)) parts.push(formatDuration(item.durationMin))
  if (hasValue(item?.elevationGainM)) parts.push(`+${item.elevationGainM} m`)
  if (hasValue(item?.rpe)) parts.push(`RPE ${item.rpe}`)
  return parts.join(' · ')
}

function round2(value) {
  return Math.round(value * 100) / 100
}

// 近 12 周趋势文案：最近 4 周周均跑量与此前 4 周周均对比。
// 返回 { hasData, label, changeText, recentAvg, previousAvg, deltaPercent, text }。
export function summarizeTrend(series) {
  const rows = Array.isArray(series) ? series : []
  const hasData = rows.some((row) => row.hasData)
  if (!hasData) {
    return {
      hasData: false,
      label: '',
      changeText: '',
      recentAvg: 0,
      previousAvg: null,
      deltaPercent: null,
      text: '暂无足够数据生成周跑量趋势。',
    }
  }
  const average = (list) => (list.length
    ? round2(list.reduce((sum, row) => sum + (Number(row.distanceKm) || 0), 0) / list.length)
    : null)
  const recentAvg = average(rows.slice(-4)) ?? 0
  const previousAvg = average(rows.slice(-8, -4))
  if (previousAvg === null) {
    return {
      hasData: true,
      label: '数据不足',
      changeText: '—',
      recentAvg,
      previousAvg: null,
      deltaPercent: null,
      text: `近 4 周周均 ${formatDistance(recentAvg)}（此前无对比数据）`,
    }
  }
  if (previousAvg === 0) {
    if (recentAvg > 0) {
      return {
        hasData: true,
        label: '上升',
        changeText: '此前 4 周无跑量',
        recentAvg,
        previousAvg,
        deltaPercent: null,
        text: `近 4 周周均 ${formatDistance(recentAvg)}，此前 4 周无跑量（上升）`,
      }
    }
    return {
      hasData: true,
      label: '持平',
      changeText: '0%',
      recentAvg,
      previousAvg,
      deltaPercent: 0,
      text: `近 4 周周均 ${formatDistance(recentAvg)}，较前 4 周 0%（持平）`,
    }
  }
  const ratio = (recentAvg - previousAvg) / previousAvg
  const deltaPercent = Math.round(ratio * 100)
  const label = ratio > 0.05 ? '上升' : ratio < -0.05 ? '下降' : '持平'
  const changeText = `${deltaPercent > 0 ? '+' : ''}${deltaPercent}%`
  return {
    hasData: true,
    label,
    changeText,
    recentAvg,
    previousAvg,
    deltaPercent,
    text: `近 4 周周均 ${formatDistance(recentAvg)}，较前 4 周 ${changeText}（${label}）`,
  }
}

// 写入已成功后先用服务端返回记录同步本地列表（PC `08e2f42` 口径）：
// 编辑替换对应记录；新建立即追加（按 id 去重，避免重复）；返回形状异常时保持原列表。
export function applySavedTraining(items, saved, editingId = null) {
  const list = Array.isArray(items) ? items : []
  if (!saved || typeof saved !== 'object') return list
  if (editingId !== null && editingId !== undefined && editingId !== '') {
    return list.map((item) => (item.id === editingId ? { ...item, ...saved } : item))
  }
  if (saved.id === undefined || saved.id === null) return list
  return list.some((item) => item.id === saved.id) ? list : [...list, saved]
}

// 删除已成功后本地立即移除，不必等待刷新请求。
export function removeSavedTraining(items, id) {
  return (Array.isArray(items) ? items : []).filter((item) => item.id !== id)
}

// 打开打卡表单时的初始值：编辑回填记录；新建用预填日期（缺省今天）。
export function initialTrainingForm({ record = null, initialDate = '', today = todayISO() } = {}) {
  if (record) return trainingFormFromRecord(record)
  return { ...emptyTrainingForm(), date: initialDate || today }
}
