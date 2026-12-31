// 阶段 04-A（Q7）：周跑量趋势（4 周滚动均值）与训练负荷估算（急性:慢性比）。
// 口径固定，供 #training 周汇总视图与测试共用；所有函数按 YYYY-MM-DD 字符串计算，不依赖时区。
import { formatDate, weekInfo } from './trainingCalendar.js'

export const RUN_TYPES = ['run', 'trail']
export const LOAD_BASES = [
  { value: 'distance', label: '按距离' },
  { value: 'duration', label: '按时长' },
]
export const LOAD_DISCLAIMER = '估算值，非医学建议'
export const TREND_WEEKS = 12

function toNumber(value) {
  if (value === null || value === undefined || value === '') return 0
  const n = Number(value)
  return Number.isFinite(n) ? n : 0
}

function hasRpe(item) {
  return item?.rpe !== null && item?.rpe !== undefined && item?.rpe !== ''
}

// 周跑量只统计「跑 / 越野」类型的距离；休息与力量不计入跑量。
export function weekDistanceKm(items) {
  return (items || []).reduce((sum, item) =>
    sum + (RUN_TYPES.includes(item.type) ? toNumber(item.distanceKm) : 0), 0)
}

// 周负荷 = Σ 单次（距离 km 或时长 min）× 该次 RPE；RPE 缺失的打卡不计入并单独计数。
// 按距离口径下休息类型距离为 0，自然不计负荷；按时长口径则按记录的时长与 RPE 计入。
export function weekLoad(items, basis = 'distance') {
  let load = 0
  let missingRpe = 0
  for (const item of items || []) {
    if (!hasRpe(item)) {
      if ((basis === 'duration' ? toNumber(item.durationMin) : toNumber(item.distanceKm)) > 0) missingRpe += 1
      continue
    }
    const value = basis === 'duration' ? toNumber(item.durationMin) : toNumber(item.distanceKm)
    load += value * Number(item.rpe)
  }
  return { load: Math.round(load * 100) / 100, missingRpe }
}

function shiftWeek(weekKey, delta) {
  const [year, month, day] = weekKey.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day + delta * 7))
  return formatDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

export function currentWeekKey(now = new Date()) {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  return weekInfo(local.toISOString().slice(0, 10)).key
}

function groupByWeek(items) {
  const groups = new Map()
  for (const item of items || []) {
    const info = weekInfo(item.date)
    if (!info) continue
    if (!groups.has(info.key)) groups.set(info.key, [])
    groups.get(info.key).push(item)
  }
  return groups
}

// 近 weeks 周（升序，最后一项为 now 所在周）的周跑量、4 周滚动均值与当周负荷。
// 4 周滚动均值 = 当周及之前 3 周跑量之和 ÷ 4（缺周按 0 计，不偷换分母）。
export function buildWeeklySeries(items, { now = new Date(), weeks = TREND_WEEKS, basis = 'distance' } = {}) {
  const anchor = currentWeekKey(now)
  const groups = groupByWeek(items)
  const keys = []
  for (let i = weeks - 1; i >= 0; i -= 1) keys.push(shiftWeek(anchor, -i))
  const rows = keys.map((key) => {
    const weekItems = groups.get(key) || []
    const info = weekInfo(key)
    const load = weekLoad(weekItems, basis)
    return {
      key,
      start: info.start,
      end: info.end,
      week: info.week,
      year: info.year,
      distanceKm: Math.round(weekDistanceKm(weekItems) * 100) / 100,
      count: weekItems.length,
      load: load.load,
      missingRpe: load.missingRpe,
      hasData: weekItems.length > 0,
    }
  })
  const byKey = new Map(rows.map((row) => [row.key, row]))
  for (let i = 0; i < rows.length; i += 1) {
    let sum = 0
    for (let j = 0; j < 4; j += 1) {
      const key = i - j >= 0 ? rows[i - j].key : shiftWeek(rows[i].key, -j)
      sum += byKey.get(key)?.distanceKm ?? 0
    }
    rows[i].rollingAvg4 = Math.round((sum / 4) * 100) / 100
  }
  return rows
}

export function loadRatioLabel(ratio) {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '数据不足'
  if (ratio < 0.8) return '低于 4 周均值'
  if (ratio <= 1.2) return '接近 4 周均值'
  return '高于 4 周均值'
}

// 急性:慢性比（ACR）= 最近 1 周负荷 ÷ 近 4 周平均周负荷；分母为 0 时不给数字，直接「数据不足」。
export function summarizeLoad(items, { now = new Date(), basis = 'distance' } = {}) {
  const series = buildWeeklySeries(items, { now, weeks: 4, basis })
  const last4 = series.map((row) => row.load)
  const sum = last4.reduce((acc, value) => acc + value, 0)
  const average = Math.round((sum / 4) * 100) / 100
  const current = series[series.length - 1]?.load ?? 0
  const ratio = average > 0 ? Math.round((current / average) * 100) / 100 : null
  const missingRpe = series.reduce((acc, row) => acc + row.missingRpe, 0)
  return {
    current,
    average,
    ratio,
    label: loadRatioLabel(ratio),
    missingRpe,
    weeks: series,
    hasData: series.some((row) => row.hasData),
  }
}

export function formatLoad(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—'
  const n = Number(value)
  return Number.isInteger(n) ? String(n) : n.toFixed(1)
}

export function formatRatio(ratio) {
  if (ratio === null || ratio === undefined || !Number.isFinite(ratio)) return '—'
  return Number(ratio).toFixed(2)
}

export function maxSeriesValue(rows) {
  return (rows || []).reduce((max, row) => Math.max(max, toNumber(row.distanceKm), toNumber(row.rollingAvg4)), 0)
}
