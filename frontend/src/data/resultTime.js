// 完赛时间支持超过 24 小时（越野赛常见 30+ 小时），与后端 TIME_RE 保持一致：H:MM:SS / HH:MM:SS。
export const RESULT_TIME_PATTERN = '\\d{1,2}:[0-5]\\d:[0-5]\\d'
const RESULT_TIME_RE = /^(\d{1,2}):([0-5]\d):([0-5]\d)$/

export function isResultTime(value) {
  return RESULT_TIME_RE.test(String(value ?? '').trim())
}

export function parseResultTime(value) {
  const match = RESULT_TIME_RE.exec(String(value ?? '').trim())
  if (!match) return { hours: 0, minutes: 0, seconds: 0 }
  return { hours: Number(match[1]), minutes: Number(match[2]), seconds: Number(match[3]) }
}

// 拆成输入框显示的字符串片段；未填写或格式不完整时全部视为空，避免把部分输入当成 0 点。
export function splitResultTime(value) {
  const match = RESULT_TIME_RE.exec(String(value ?? '').trim())
  if (!match) return { hours: '', minutes: '', seconds: '' }
  return { hours: match[1].padStart(2, '0'), minutes: match[2], seconds: match[3] }
}

export function formatResultTime(hours, minutes, seconds) {
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

// 单个时/分/秒输入框：只保留最多两位数字，超过范围收敛到上限，空串保持未填写。
export function sanitizeResultTimePart(value, max) {
  const digits = String(value ?? '').replace(/\D/g, '').slice(0, 2)
  if (!digits) return ''
  return Number(digits) > max ? String(max) : digits
}

// 失焦时把 4 补成 04；空串不补零，避免把未填写误当成 00。
export function padResultTimePart(value, max) {
  const digits = sanitizeResultTimePart(value, max)
  return digits ? digits.padStart(2, '0') : ''
}
