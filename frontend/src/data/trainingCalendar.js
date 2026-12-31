// 训练管理日历与周汇总的纯函数：月历网格（周一开头）、自然周分组、日期范围筛选。
// 全部按 YYYY-MM-DD 字符串计算，不依赖时区，便于测试与服务端日期一致。
import { REST_TYPE } from './trainings.js'

export const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日']

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

export function parseDate(text) {
  if (!DATE_RE.test(String(text || ''))) return null
  const [year, month, day] = text.split('-').map(Number)
  return { year, month, day }
}

export function formatDate(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

// 周一 = 0 … 周日 = 6
export function weekdayIndex(text) {
  const parts = parseDate(text)
  if (!parts) return 0
  const day = new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay()
  return (day + 6) % 7
}

// 返回 6 行 × 7 列的月历；不属于本月的格子为 null。
export function monthGrid(year, month) {
  const total = daysInMonth(year, month)
  const firstOffset = weekdayIndex(formatDate(year, month, 1))
  const cells = []
  for (let i = 0; i < 42; i += 1) {
    const day = i - firstOffset + 1
    cells.push(day >= 1 && day <= total ? formatDate(year, month, day) : null)
  }
  const weeks = []
  for (let row = 0; row < 6; row += 1) weeks.push(cells.slice(row * 7, row * 7 + 7))
  // 去掉末尾整周空白，避免无意义的空行
  while (weeks.length > 1 && weeks[weeks.length - 1].every((cell) => cell === null)) weeks.pop()
  return weeks
}

export function monthLabel(year, month) {
  return `${year} 年 ${month} 月`
}

// 自然周（周一至周日）信息，week 为 ISO 周序号。
export function weekInfo(text) {
  const parts = parseDate(text)
  if (!parts) return null
  const date = new Date(Date.UTC(parts.year, parts.month - 1, parts.day))
  const weekday = (date.getUTCDay() + 6) % 7
  const monday = new Date(date)
  monday.setUTCDate(monday.getUTCDate() - weekday)
  const sunday = new Date(monday)
  sunday.setUTCDate(sunday.getUTCDate() + 6)
  const week = isoWeekNumber(date)
  const isoYear = isoWeekYear(date)
  return {
    key: formatDate(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate()),
    week,
    year: isoYear,
    start: formatDate(monday.getUTCFullYear(), monday.getUTCMonth() + 1, monday.getUTCDate()),
    end: formatDate(sunday.getUTCFullYear(), sunday.getUTCMonth() + 1, sunday.getUTCDate()),
  }
}

function isoWeekYear(date) {
  const thursday = new Date(date)
  const weekday = (thursday.getUTCDay() + 6) % 7
  thursday.setUTCDate(thursday.getUTCDate() - weekday + 3)
  return thursday.getUTCFullYear()
}

function isoWeekNumber(date) {
  const thursday = new Date(date)
  const weekday = (thursday.getUTCDay() + 6) % 7
  thursday.setUTCDate(thursday.getUTCDate() - weekday + 3)
  const yearStart = new Date(Date.UTC(thursday.getUTCFullYear(), 0, 1))
  return Math.ceil(((thursday - yearStart) / 86400000 + 1) / 7)
}

export function formatDateLabel(text) {
  const parts = parseDate(text)
  if (!parts) return text || ''
  return `${parts.year} 年 ${parts.month} 月 ${parts.day} 日（周${WEEKDAY_LABELS[weekdayIndex(text)]}）`
}

export function weekLabel(info) {
  return `${info.year} 年第 ${info.week} 周（${info.start.slice(5)} ~ ${info.end.slice(5)}）`
}

// 范围：week（本周）/ month（本月）/ all（全部），起点都包含今天所在区间。
export function rangeBounds(range, now = new Date()) {
  const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000)
  const today = local.toISOString().slice(0, 10)
  if (range === 'week') {
    const info = weekInfo(today)
    return { from: info.start, to: info.end }
  }
  if (range === 'month') {
    return { from: today.slice(0, 7) + '-01', to: today }
  }
  return { from: '', to: '' }
}

export function filterTrainings(items, { range = 'all', type = 'all', now = new Date() } = {}) {
  const bounds = rangeBounds(range, now)
  return (items || []).filter((item) => {
    if (type !== 'all' && item.type !== type) return false
    if (bounds.from && (!item.date || item.date < bounds.from)) return false
    if (bounds.to && (!item.date || item.date > bounds.to)) return false
    return true
  })
}

export function groupByWeek(items) {
  const groups = new Map()
  for (const item of items || []) {
    const info = weekInfo(item.date)
    if (!info) continue
    if (!groups.has(info.key)) groups.set(info.key, { info, items: [] })
    groups.get(info.key).items.push(item)
  }
  return [...groups.values()].sort((a, b) => b.info.start.localeCompare(a.info.start))
}

export function groupByDate(items) {
  const groups = new Map()
  for (const item of items || []) {
    const key = item.date || ''
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  return [...groups.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, entries]) => ({ date, entries }))
}

export function monthItems(items) {
  const map = new Map()
  for (const item of items || []) {
    if (!item.date) continue
    if (!map.has(item.date)) map.set(item.date, [])
    map.get(item.date).push(item)
  }
  return map
}

export function restAwareDistance(item) {
  return item?.type === REST_TYPE ? 0 : Number(item?.distanceKm) || 0
}
