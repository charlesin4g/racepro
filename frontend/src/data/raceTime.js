// 赛事时间解析与推算（纯函数，无 DOM 依赖）。
// 所有“上海时区”推算按固定 UTC+8 计算（Asia/Shanghai 无夏令时），避免依赖运行环境本地时区。
export const SHANGHAI_OFFSET_MINUTES = 480
export const SHANGHAI_TZID = 'Asia/Shanghai'

const OFFSET_MS = SHANGHAI_OFFSET_MINUTES * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const pad2 = (value) => String(value).padStart(2, '0')

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

function daysInMonth(year, month) {
  if (month === 2) return isLeapYear(year) ? 29 : 28
  return [4, 6, 9, 11].includes(month) ? 30 : 31
}

function validParts(year, month, day) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false
  if (year < 1900 || year > 2200 || month < 1 || month > 12 || day < 1) return false
  return day <= daysInMonth(year, month)
}

function validClock(hour, minute, second = 0) {
  return Number.isInteger(hour) && Number.isInteger(minute) && Number.isInteger(second)
    && hour >= 0 && hour <= 23 && minute >= 0 && minute <= 59 && second >= 0 && second <= 59
}

export function dateString(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`
}

// 解析 YYYY-MM-DD（忽略时间部分），非法日期返回空字符串。
export function parseDateOnly(value) {
  const text = String(value ?? '').trim()
  const match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(text)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (!validParts(year, month, day)) return ''
  return dateString(year, month, day)
}

export function addDaysToDate(date, days) {
  const normalized = parseDateOnly(date)
  if (!normalized || !Number.isInteger(days)) return ''
  const [year, month, day] = normalized.split('-').map(Number)
  const time = Date.UTC(year, month - 1, day) + days * DAY_MS
  const next = new Date(time)
  return dateString(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate())
}

// 两个日期相差的天数（to - from），格式非法返回 null。
export function daysBetweenDates(fromDate, toDate) {
  const from = parseDateOnly(fromDate)
  const to = parseDateOnly(toDate)
  if (!from || !to) return null
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS)
}

// 把上海时区的墙上时间换算为 epoch 毫秒。
export function shanghaiToEpoch(year, month, day, hour = 0, minute = 0, second = 0) {
  return Date.UTC(year, month - 1, day, hour, minute, second) - OFFSET_MS
}

// epoch 毫秒 → 上海时区墙上时间（YYYY-MM-DD HH:MM）。
export function formatShanghaiDateTime(ms, { seconds = false } = {}) {
  if (!Number.isFinite(ms)) return ''
  const shifted = new Date(ms + OFFSET_MS)
  const date = dateString(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate())
  const clock = `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}${seconds ? `:${pad2(shifted.getUTCSeconds())}` : ''}`
  return `${date} ${clock}`
}

export function formatShanghaiDate(ms) {
  if (!Number.isFinite(ms)) return ''
  const shifted = new Date(ms + OFFSET_MS)
  return dateString(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate())
}

// 上海时区下的“今天”（YYYY-MM-DD）。
export function shanghaiToday(now = new Date()) {
  const value = now instanceof Date ? now : new Date(now)
  if (Number.isNaN(value.getTime())) return ''
  return formatShanghaiDate(value.getTime())
}

// 解析带时区的 ISO 时间：返回上海时区的墙上时间。失败返回 null。
function parseOffsetDateTime(text) {
  const match = /^(\d{4})-(\d{1,2})-(\d{1,2})[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})$/i.exec(text)
  if (!match) return null
  const [year, month, day, hour, minute] = [Number(match[1]), Number(match[2]), Number(match[3]), Number(match[4]), Number(match[5])]
  const second = match[6] ? Number(match[6]) : 0
  if (!validParts(year, month, day) || !validClock(hour, minute, second)) return null
  const zone = match[7].toUpperCase()
  let offsetMinutes = 0
  if (zone === 'Z') offsetMinutes = 0
  else {
    const sign = zone[0] === '-' ? -1 : 1
    const digits = zone.slice(1).replace(':', '')
    offsetMinutes = sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)))
  }
  // 先把输入的墙上时间按其时区折算为 UTC，再换成上海时间。
  const utcMs = Date.UTC(year, month - 1, day, hour, minute, second) - offsetMinutes * 60000
  const shifted = new Date(utcMs + OFFSET_MS)
  return {
    date: dateString(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate()),
    time: `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`,
    seconds: pad2(shifted.getUTCSeconds()),
    ms: utcMs,
  }
}

// 解析日期时间文本：
//   - YYYY-MM-DD（仅日期）
//   - YYYY-MM-DDTHH:MM / YYYY-MM-DD HH:MM（可带 :SS 与 Z / ±HH:MM 时区）
//   - HH:MM / HH:MM:SS（需要 baseDate 补齐日期）
// 返回 { date, time, hasTime, ms } 或 null。ms 为 null 表示仅有日期。
export function parseDateTime(value, baseDate = '') {
  const text = String(value ?? '').trim()
  if (!text) return null
  const offsetParsed = parseOffsetDateTime(text)
  if (offsetParsed) {
    return { date: offsetParsed.date, time: offsetParsed.time, hasTime: true, ms: offsetParsed.ms }
  }
  const full = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?$/.exec(text)
  if (full) {
    const [year, month, day] = [Number(full[1]), Number(full[2]), Number(full[3])]
    if (!validParts(year, month, day)) return null
    const date = dateString(year, month, day)
    if (full[4] === undefined) return { date, time: '', hasTime: false, ms: null }
    const hour = Number(full[4])
    const minute = Number(full[5])
    const second = full[6] ? Number(full[6]) : 0
    if (!validClock(hour, minute, second)) return null
    return {
      date,
      time: `${pad2(hour)}:${pad2(minute)}`,
      hasTime: true,
      ms: shanghaiToEpoch(year, month, day, hour, minute, second),
    }
  }
  const timeOnly = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(text)
  if (timeOnly) {
    const hour = Number(timeOnly[1])
    const minute = Number(timeOnly[2])
    const second = timeOnly[3] ? Number(timeOnly[3]) : 0
    if (!validClock(hour, minute, second)) return null
    const base = parseDateOnly(baseDate)
    if (!base) return null
    const [year, month, day] = base.split('-').map(Number)
    return {
      date: base,
      time: `${pad2(hour)}:${pad2(minute)}`,
      hasTime: true,
      ms: shanghaiToEpoch(year, month, day, hour, minute, second),
    }
  }
  return null
}

// 组别/赛事起跑时间：HH:MM 用赛事日期补齐；完整日期时间保留自身日期；缺失或非法返回 null。
export function parseStartTime(startTime, raceDate = '') {
  return parseDateTime(startTime, raceDate)
}

export function parseDeadline(deadline) {
  return parseDateTime(deadline, '')
}

// 关门时长：接受 `6`、`6 小时`、`9.5 小时`、`6h`、`6:30`（时:分）等；非数字（如「候选制」）返回 null。
export function parseCutoffHours(value) {
  const text = String(value ?? '').trim()
  if (!text) return null
  const hours = /^(\d+(?:\.\d+)?)\s*(?:小时|个小时|h|hr|hrs|hours?)?$/i.exec(text)
  if (hours) {
    const number = Number(hours[1])
    return Number.isFinite(number) && number > 0 && number <= 240 ? number : null
  }
  const clock = /^(\d{1,2}):(\d{2})$/.exec(text)
  if (clock) {
    const minutes = Number(clock[1]) * 60 + Number(clock[2])
    if (minutes > 0 && minutes <= 240 * 60) return Math.round((minutes / 60) * 100) / 100
  }
  return null
}

export function addHours(ms, hours) {
  if (!Number.isFinite(ms) || !Number.isFinite(hours)) return null
  return ms + hours * 60 * 60 * 1000
}

// 截止 / 开赛倒计时文案：未知、已过、当天、未来都能明确表达，不出现负数。
export function countdownLabel(kind, value, now = new Date()) {
  const parsed = parseDateTime(value, '')
  const target = parsed?.date || parseDateOnly(value)
  const nowDate = now instanceof Date ? now : new Date(now)
  const today = shanghaiToday(nowDate)
  const isDeadline = kind === 'deadline'
  if (!target || !today) {
    return { state: 'unknown', days: null, text: isDeadline ? '报名截止时间待公布' : '开赛日期待公布' }
  }
  const days = daysBetweenDates(today, target)
  if (days < 0) {
    return { state: 'past', days, text: isDeadline ? '报名已截止' : '比赛日期已过' }
  }
  // 带具体时刻的截止时间：当天已过时刻也算已截止，不写「今天截止」误导。
  if (isDeadline && days === 0 && parsed?.hasTime && Number.isFinite(parsed.ms) && parsed.ms <= nowDate.getTime()) {
    return { state: 'past', days: 0, text: '报名已截止' }
  }
  if (days === 0) {
    return { state: 'today', days: 0, text: isDeadline ? '今天报名截止' : '今天开赛' }
  }
  return { state: 'upcoming', days, text: isDeadline ? `距报名截止 ${days} 天` : `距开赛 ${days} 天` }
}
