// 我的赛事日历导出（RFC 5545 .ics）纯函数，无 DOM 依赖。
// 一次性用户主动导出：文件内 VALARM 由用户自己的日历 App 触发，不做订阅链接/后台提醒。
import {
  SHANGHAI_TZID,
  addDaysToDate,
  formatShanghaiDateTime,
  parseCutoffHours,
  parseDateOnly,
  parseDateTime,
  parseStartTime,
} from './raceTime.js'

export const DEFAULT_LEAD_DAYS = [1, 3]
export const LEAD_DAY_OPTIONS = [1, 3, 7]
export const DISCLAIMER = '非官方日程，以主办方公告为准'
const PRODID = '-//RacePro//RacePro Race Calendar//ZH'
const LINE_END = '\r\n'

const pad2 = (value) => String(value).padStart(2, '0')

// RFC 5545 TEXT 转义：反斜杠、分号、逗号与换行。
export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n')
}

// 按 UTF-8 octet 折行（每行不超过 75 octets，续行以单个空格开头），不切分多字节字符。
export function foldIcsLine(line, limit = 75) {
  const text = String(line ?? '')
  const encoder = new TextEncoder()
  const byteLength = (value) => (typeof encoder.encode === 'function' ? encoder.encode(value).length : value.length)
  if (byteLength(text) <= limit) return text
  const lines = []
  let current = ''
  let currentBytes = 0
  let budget = limit
  for (const char of text) {
    const size = byteLength(char)
    if (currentBytes + size > budget && current) {
      lines.push(current)
      current = char
      currentBytes = size
      budget = limit - 1 // 续行首字符是空格，占用 1 octet
    } else {
      current += char
      currentBytes += size
    }
  }
  if (current) lines.push(current)
  return lines.map((segment, index) => (index === 0 ? segment : ` ${segment}`)).join(LINE_END)
}

function icsDate(date) {
  return String(date).replace(/-/g, '')
}

function icsCompactDateTime(date, time, seconds = '00') {
  return `${icsDate(date)}T${String(time).replace(':', '')}${seconds}`
}

function icsUtcStamp(value) {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return '19700101T000000Z'
  const iso = date.toISOString() // 2026-12-31T07:00:00.000Z
  return `${iso.slice(0, 4)}${iso.slice(5, 7)}${iso.slice(8, 10)}T${iso.slice(11, 13)}${iso.slice(14, 16)}${iso.slice(17, 19)}Z`
}

export function normalizeLeadDaysOption(leadDays) {
  const source = Array.isArray(leadDays) ? leadDays : DEFAULT_LEAD_DAYS
  const unique = [...new Set(source.map((value) => Number(value)))]
    .filter((value) => Number.isInteger(value) && value >= 1 && value <= 30)
    .sort((a, b) => a - b)
  return unique
}

function normalizeLeadDays(leadDays) {
  const unique = normalizeLeadDaysOption(leadDays)
  return unique.length ? unique : [...DEFAULT_LEAD_DAYS]
}

function withAlarms(lines, alarms) {
  for (const alarm of alarms) {
    lines.push('BEGIN:VALARM')
    lines.push('ACTION:DISPLAY')
    lines.push(`DESCRIPTION:${escapeIcsText(alarm.description)}`)
    lines.push(`TRIGGER;RELATED=START:-P${alarm.days}D`)
    lines.push('END:VALARM')
  }
  return lines
}

// 事件行构造：allDay/timed + 可选多日 + 可选 VALARM。
export function buildIcsEvent({
  uid,
  summary,
  description = '',
  location = '',
  startDate,
  startTime = '',
  endDate = '',
  endTime = '',
  allDay = false,
  alarms = [],
  stamp = new Date(),
}) {
  const startDay = parseDateOnly(startDate)
  if (!uid || !summary || !startDay) return null
  const lines = ['BEGIN:VEVENT']
  lines.push(`UID:${uid}`)
  lines.push(`DTSTAMP:${icsUtcStamp(stamp)}`)
  if (allDay) {
    const endDay = addDaysToDate(parseDateOnly(endDate) || startDay, 1)
    lines.push(`DTSTART;VALUE=DATE:${icsDate(startDay)}`)
    lines.push(`DTEND;VALUE=DATE:${icsDate(endDay)}`)
  } else {
    const start = startTime || '00:00'
    lines.push(`DTSTART;TZID=${SHANGHAI_TZID}:${icsCompactDateTime(startDay, start)}`)
    if (endDate || endTime) {
      const endDay = parseDateOnly(endDate) || startDay
      const finish = endTime || '00:00'
      lines.push(`DTEND;TZID=${SHANGHAI_TZID}:${icsCompactDateTime(endDay, finish)}`)
    }
  }
  lines.push(`SUMMARY:${escapeIcsText(summary)}`)
  if (description) lines.push(`DESCRIPTION:${escapeIcsText(description)}`)
  if (location) lines.push(`LOCATION:${escapeIcsText(location)}`)
  lines.push('STATUS:CONFIRMED')
  lines.push('TRANSP:TRANSPARENT')
  withAlarms(lines, alarms)
  lines.push('END:VEVENT')
  return lines
}

export function serializeCalendar(eventLines, { name = 'RacePro 我的赛事', stamp = new Date() } = {}) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    `PRODID:${PRODID}`,
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeIcsText(name)}`,
    `X-WR-TIMEZONE:${SHANGHAI_TZID}`,
    'BEGIN:VTIMEZONE',
    `TZID:${SHANGHAI_TZID}`,
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0800',
    'TZOFFSETTO:+0800',
    'TZNAME:CST',
    'END:STANDARD',
    'END:VTIMEZONE',
  ]
  for (const event of eventLines) if (Array.isArray(event)) lines.push(...event)
  lines.push('END:VCALENDAR')
  return lines.map((line) => foldIcsLine(line)).join(LINE_END) + LINE_END
}

function safeUidPart(value) {
  const text = String(value ?? '').trim()
  if (!text) return 'race'
  // UID 保持稳定且不含空白/控制字符；中文保留为 UTF-8（合法 UID 文本）。
  const encoded = encodeURIComponent(text).replace(/%/g, '_')
  return encoded.length > 200 ? `${encoded.slice(0, 160)}-${encoded.length}` : (encoded || 'race')
}

export function eventUid(raceId, groupKey, kind) {
  return `racepro-${safeUidPart(raceId)}-${safeUidPart(groupKey || 'all')}-${kind}@racepro.local`
}

function matchGroups(race, selectedGroups) {
  const groups = Array.isArray(race?.groups) ? race.groups : []
  const wanted = (Array.isArray(selectedGroups) ? selectedGroups : [])
    .map((name) => String(name ?? '').trim())
    .filter(Boolean)
  if (!wanted.length) return []
  const matched = []
  for (const name of wanted) {
    const lower = name.toLowerCase()
    const hit = groups.find((group) => String(group?.name ?? '').trim().toLowerCase() === lower)
      || groups.find((group) => String(group?.code ?? '').trim().toLowerCase() === lower)
    if (hit && !matched.includes(hit)) matched.push(hit)
  }
  return matched
}

function buildStartEvent({ race, group, groupKey, leadDays, stamp }) {
  const raceId = race?.id ?? race?.raceId ?? ''
  const date = parseDateOnly(race?.date)
  if (!raceId || !date) return null
  const dateEnd = parseDateOnly(race?.dateEnd)
  const multiDay = Boolean(dateEnd && dateEnd > date)
  const startParsed = parseStartTime(group?.startTime, date)
  const cutoffHours = parseCutoffHours(group?.cutoff)
  const cutoffEstimate = startParsed && cutoffHours !== null
    ? { ms: startParsed.ms + cutoffHours * 3600 * 1000 }
    : null
  const cutoffText = cutoffEstimate ? formatCutoffClock(cutoffEstimate.ms, cutoffHours) : ''

  const summary = group?.name ? `${race?.name || '赛事'} · ${group.name}` : (race?.name || '赛事')
  const descriptionLines = [
    race?.name ? `赛事：${race.name}` : '',
    group?.name ? `组别：${group.name}` : '',
    `比赛日期：${date}${multiDay ? ` 至 ${dateEnd}` : ''}`,
    startParsed ? `起跑时间：${startParsed.date} ${startParsed.time}（Asia/Shanghai）` : '起跑时间：待公布',
    cutoffHours !== null ? `关门时长：${group?.cutoff || `${cutoffHours} 小时`}` : '',
    cutoffText ? `预计关门时间：${cutoffText}（按起跑时间 + 关门时长推算）` : '',
    DISCLAIMER,
  ].filter(Boolean)
  const allDay = !startParsed
  // 起跑时间自带完整日期（如 YYYY-MM-DDTHH:MM 或带时区换算后）时以该日期为准，避免 DTSTART 与备注/关门推算日期不一致。
  const eventStartDate = allDay ? date : startParsed.date
  const alarms = leadDays.map((days) => ({ days, description: `${summary} 赛前提醒` }))
  let startTimeText = ''
  let endDateText = ''
  let endTimeText = ''
  if (!allDay) {
    startTimeText = startParsed.time
    if (multiDay) {
      let endDay = addDaysToDate(dateEnd, 1)
      if (!endDay || endDay <= eventStartDate) endDay = addDaysToDate(eventStartDate, 1)
      endDateText = endDay
      endTimeText = '00:00'
    } else if (cutoffEstimate) {
      const cutoffAt = new Date(cutoffEstimate.ms + 8 * 3600 * 1000)
      endDateText = `${cutoffAt.getUTCFullYear()}-${pad2(cutoffAt.getUTCMonth() + 1)}-${pad2(cutoffAt.getUTCDate())}`
      endTimeText = `${pad2(cutoffAt.getUTCHours())}:${pad2(cutoffAt.getUTCMinutes())}`
    }
  } else {
    endDateText = multiDay ? dateEnd : ''
  }
  const lines = buildIcsEvent({
    uid: eventUid(raceId, groupKey, 'race'),
    summary,
    description: descriptionLines.join('\n'),
    location: String(race?.location || ''),
    startDate: eventStartDate,
    startTime: startTimeText,
    endDate: endDateText,
    endTime: endTimeText,
    allDay,
    alarms,
    stamp,
  })
  if (!lines) return null
  return {
    kind: 'race',
    uid: eventUid(raceId, groupKey, 'race'),
    summary,
    allDay,
    multiDay,
    startDate: eventStartDate,
    endDate: multiDay ? dateEnd : eventStartDate,
    lines,
  }
}

function formatCutoffClock(ms, cutoffHours) {
  const shifted = new Date(ms + 8 * 3600 * 1000)
  const date = `${shifted.getUTCFullYear()}-${pad2(shifted.getUTCMonth() + 1)}-${pad2(shifted.getUTCDate())}`
  return `${date} ${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`
}

function buildDeadlineEvent({ race, leadDays, stamp }) {
  const raceId = race?.id ?? race?.raceId ?? ''
  const parsed = parseDateTime(race?.deadline, '')
  if (!raceId || !parsed) return null
  const timed = parsed.hasTime
  // 定时截止事件固定 30 分钟；按上海时区换算结束日期，跨零点时 DTEND 落到次日，保证不早于 DTSTART。
  const endStamp = timed ? formatShanghaiDateTime(parsed.ms + 30 * 60000) : ''
  const endDate = timed ? endStamp.slice(0, 10) : parsed.date
  const endTime = timed ? endStamp.slice(11, 16) : ''
  const summary = `${race?.name || '赛事'} · 报名截止`
  const descriptionLines = [
    race?.name ? `赛事：${race.name}` : '',
    `报名截止：${parsed.date}${timed ? ` ${parsed.time}` : '（仅日期）'}（Asia/Shanghai）`,
    '请以主办方最新公告为准。',
    DISCLAIMER,
  ].filter(Boolean)
  const lines = buildIcsEvent({
    uid: eventUid(raceId, 'all', 'deadline'),
    summary,
    description: descriptionLines.join('\n'),
    location: String(race?.location || ''),
    startDate: parsed.date,
    startTime: timed ? parsed.time : '',
    endDate,
    endTime: timed ? endTime : '',
    allDay: !timed,
    alarms: leadDays.map((days) => ({ days, description: `${summary} 提醒` })),
    stamp,
  })
  if (!lines) return null
  return {
    kind: 'deadline',
    uid: eventUid(raceId, 'all', 'deadline'),
    summary,
    allDay: !timed,
    startDate: parsed.date,
    lines,
  }
}

// 单场赛事：按匹配到的官方组别各出一个开赛事件；匹配不到（或无选择）回退赛事级。
export function buildRaceCalendarEvents(race, { selectedGroups = [], leadDays = DEFAULT_LEAD_DAYS, stamp = new Date(), snapshot = false } = {}) {
  const events = []
  const warnings = []
  const raceId = race?.id ?? race?.raceId ?? ''
  if (!raceId) return { events, warnings }
  if (!parseDateOnly(race?.date)) {
    warnings.push({ raceId, code: 'missing-date', message: '比赛日期缺失或无法解析，已跳过开赛事件。' })
  } else {
    if (snapshot) warnings.push({ raceId, code: 'snapshot', message: '赛事详情暂不可用，已按本地快照日期生成全天事件。' })
    const matched = matchGroups(race, selectedGroups)
    const targets = matched.length
      ? matched.map((group) => ({ group, groupKey: String(group?.name || group?.code || '').trim() }))
      : [{ group: { name: '', startTime: race?.startTime, cutoff: race?.cutoff, elevation: race?.elevation, distance: race?.distance }, groupKey: 'all' }]
    for (const target of targets) {
      const event = buildStartEvent({ race, group: target.group, groupKey: target.groupKey, leadDays, stamp })
      if (event) events.push(event)
    }
  }
  const deadlineEvent = buildDeadlineEvent({ race, leadDays, stamp })
  if (deadlineEvent) events.push(deadlineEvent)
  return { events, warnings }
}

// 批量构建：items = [{ race, selectedGroups, snapshot }]。返回完整 .ics 文本与事件摘要。
export function buildCalendar({ items = [], leadDays = DEFAULT_LEAD_DAYS, now = new Date(), name = 'RacePro 我的赛事' } = {}) {
  const days = normalizeLeadDays(leadDays)
  const effectiveDays = Array.isArray(leadDays) && leadDays.length === 0 ? [] : days
  const stamp = now instanceof Date ? now : new Date(now)
  const eventLines = []
  const events = []
  const warnings = []
  const seen = new Set()
  for (const item of Array.isArray(items) ? items : []) {
    const race = item?.race
    if (!race) continue
    const raceId = race?.id ?? race?.raceId ?? ''
    if (!raceId) continue
    const { events: built, warnings: itemWarnings } = buildRaceCalendarEvents(race, {
      selectedGroups: item?.selectedGroups || [],
      leadDays: effectiveDays,
      stamp,
      snapshot: Boolean(item?.snapshot),
    })
    for (const warning of itemWarnings) warnings.push(warning)
    for (const event of built) {
      if (seen.has(event.uid)) continue
      seen.add(event.uid)
      eventLines.push(event.lines)
      events.push(event)
    }
  }
  const content = eventLines.length ? serializeCalendar(eventLines, { name, stamp }) : ''
  return {
    content,
    events,
    warnings,
    leadDays: effectiveDays,
    eventCount: events.length,
    filename: calendarFileName(stamp),
  }
}

export function calendarFileName(now = new Date()) {
  const date = now instanceof Date ? now : new Date(now)
  if (Number.isNaN(date.getTime())) return 'racepro-calendar.ics'
  return `racepro-calendar-${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}.ics`
}

// 触发浏览器下载（仅在 DOM 环境调用；失败时抛错由调用方提示）。
export function downloadIcsFile(filename, content) {
  if (typeof document === 'undefined' || typeof URL === 'undefined' || typeof Blob === 'undefined') {
    throw new Error('当前环境不支持下载日历文件。')
  }
  const blob = new Blob([content], { type: 'text/calendar;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename || 'racepro-calendar.ics'
  link.style.display = 'none'
  document.body?.appendChild(link)
  link.click()
  link.remove?.()
  setTimeout(() => URL.revokeObjectURL?.(url), 1000)
}

export default {
  buildCalendar,
  buildIcsEvent,
  buildRaceCalendarEvents,
  calendarFileName,
  downloadIcsFile,
  escapeIcsText,
  eventUid,
  foldIcsLine,
  serializeCalendar,
  DISCLAIMER,
  LEAD_DAY_OPTIONS,
  DEFAULT_LEAD_DAYS,
}
