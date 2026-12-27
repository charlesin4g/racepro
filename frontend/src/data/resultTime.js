// 完赛时间支持超过 24 小时（越野赛常见 30+ 小时），与后端 TIME_RE 保持一致：H:MM:SS / HH:MM:SS。
export const RESULT_TIME_PATTERN = '\\d{1,2}:[0-5]\\d:[0-5]\\d'
const RESULT_TIME_RE = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/

export function parseResultTime(value) {
  const match = RESULT_TIME_RE.exec(String(value ?? '').trim())
  if (!match) return { hours: 0, minutes: 0, seconds: 0 }
  return { hours: Number(match[1]), minutes: Number(match[2]), seconds: Number(match[3]) }
}

export function formatResultTime(hours, minutes, seconds) {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
